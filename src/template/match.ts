import {
  encode,
  parseTemplate,
  type TemplateElement,
  type TemplateVariable,
} from "./engine.js";
import { operators, type OperatorSpec } from "./operators.js";
import type { Operator } from "./types.js";

/**
 * Values read from a URL, keyed by variable name and percent-decoded: a
 * string, or a list of strings for an exploded variable.
 */
export type MatchedValues = Readonly<
  Record<string, readonly string[] | string>
>;

/**
 * A template compiled for URL Matching: a function that reads a URL's
 * values, or the reason the template can't be matched. The reason never
 * includes values.
 */
export type TemplateMatcher =
  | {
      /** The URL's values, or `undefined` when it doesn't fit the template. */
      readonly match: (url: URL) => MatchedValues | undefined;
      readonly supported: true;
    }
  | { readonly reason: string; readonly supported: false };

type Expression = Extract<TemplateElement, { kind: "expression" }>;

/**
 * One way an expression can match the text at a given position: where it
 * ends, the values it reads, and how many of its variables it leaves
 * undefined.
 */
interface ExpressionCandidate {
  readonly end: number;
  readonly skipped: number;
  readonly values: MatchedValues;
}

/** Compiles a path or fragment expression for one operator. */
type ExpressionCompiler = (expression: Expression) => ExpressionMatcher;

/**
 * Lists the ways an expression can match the text from `start`, in order of
 * preference. Yielding longer matches first gives leftmost-longest matching.
 */
type ExpressionMatcher = (
  text: string,
  start: number,
) => Iterable<ExpressionCandidate>;

/** Path or fragment text, compiled: encoded literal text, or an expression. */
type MatchToken =
  | { readonly kind: "expression"; readonly match: ExpressionMatcher }
  | { readonly kind: "literal"; readonly text: string };

/**
 * The URL part an operator's expressions belong to, and how a path or
 * fragment expression is compiled. Query expressions are read by key, so
 * they have no compiler.
 */
interface OperatorMatching {
  readonly compile?: ExpressionCompiler;
  readonly part: UrlPart;
}

/** Reads one part of a URL, or `undefined` when it doesn't fit. */
type PartMatcher = (url: URL) => MatchedValues | undefined;

/**
 * A template split into its path, query and fragment parts. Literal text
 * after `?` belongs to the query part, and after `#` to the fragment part.
 */
type TemplateParts = Readonly<Record<UrlPart, readonly TemplateElement[]>>;

interface Unsupported {
  readonly reason: string;
}

/** A URL's parts, which a template's elements are split into. */
type UrlPart = "fragment" | "path" | "query";

/** One value a variable can read, and where its text ends. */
interface ValueCandidate<
  Value extends readonly string[] | string = readonly string[] | string,
> {
  readonly end: number;
  readonly value: Value;
}

/**
 * Each operator's URL part and expression compiler, keyed by operator
 * character. `ExpressionPart` in `./types.ts` reads the parts from here.
 */
export const operatorMatching = {
  /** `{x}`, `{x,y}` and `{x*}`: comma-separated values without `/`. */
  "": { compile: compileUnnamed("/"), part: "path" },
  ";": { compile: compilePathStyle, part: "path" },
  "?": { part: "query" },
  /**
   * `{.x}` and `{.x*}`: optional `.`-prefixed values. A value never contains
   * `.`, so a preceding variable keeps everything up to the last dot.
   */
  ".": { compile: compileUnnamed("/."), part: "path" },
  /** `{/x}` and `{/x*}`: optional `/`-prefixed segments. */
  "/": { compile: compileUnnamed("/"), part: "path" },
  "&": { part: "query" },
  /** `{#x}`: the hash. */
  "#": { compile: compileFragmentExpression, part: "fragment" },
  /** `{+x}`: like `{x}`, but values may contain `/`. */
  "+": { compile: compileUnnamed(""), part: "path" },
} as const satisfies Readonly<Record<Operator, OperatorMatching>>;

const matchingByCharacter: Readonly<
  Record<string, OperatorMatching | undefined>
> = operatorMatching;

const operatorCharacterOf = new Map(
  Object.entries(operators).map(([character, spec]) => [spec, character]),
);

const cache = new Map<string, TemplateMatcher>();

/** The parts of a template, in the order a URL has them. */
const partOrder: readonly UrlPart[] = ["path", "query", "fragment"];

/**
 * Compiles a template for URL Matching. Compiled once and cached per
 * template, as parsing is.
 */
export function compileTemplateMatcher(template: string): TemplateMatcher {
  const cached = cache.get(template);
  if (cached) {
    return cached;
  }

  const parts = splitParts(parseTemplate(template));
  const compiled = "reason" in parts ? parts : compileParts(parts);
  const matcher: TemplateMatcher =
    "reason" in compiled
      ? { reason: compiled.reason, supported: false }
      : { match: (url) => matchParts(compiled, url), supported: true };
  cache.set(template, matcher);
  return matcher;
}

/**
 * `{#x}`: `#`, then the expression's values joined by `,`. Reserved
 * characters, including `/`, are allowed, and so is `,` in an expression's
 * only variable. An exploded variable reads a list of one or more items.
 * Without `#`, every variable is left undefined.
 */
function compileFragmentExpression({
  variables,
}: Expression): ExpressionMatcher {
  const stops = variables.length > 1 ? "," : "";

  return function* (text, start) {
    if (text.startsWith("#", start)) {
      const candidates = readVariables(
        variables,
        start + 1,
        ({ explode }, _index, position, values) => {
          const separator = Object.keys(values).length === 0 ? "" : ",";
          if (!text.startsWith(separator, position)) {
            return [];
          }
          const from = position + separator.length;
          return explode
            ? listCandidates(text, from)
            : valueCandidates(text, from, stops);
        },
        () => "next",
      );
      for (const { end, values } of candidates) {
        if (Object.keys(values).length > 0) {
          yield { end, skipped: 0, values };
        }
      }
    }
    yield { end: start, skipped: 0, values: {} };
  };
}

/**
 * The fragment part: literal text, which must equal the URL's hash, and
 * `{#x}` expressions.
 */
function compileFragmentPart(
  elements: readonly TemplateElement[],
): PartMatcher | Unsupported {
  const tokens = compileTokens(elements);
  if ("reason" in tokens) {
    return tokens;
  }

  return ({ hash }) =>
    decode(hash) === undefined
      ? undefined
      : matchTokens(tokens, hash, 0, 0, {}, 0);
}

function compileParts(
  parts: TemplateParts,
): readonly PartMatcher[] | Unsupported {
  const matchers: PartMatcher[] = [];
  for (const compiled of [
    compilePathPart(parts.path),
    parts.query.length === 0 ? undefined : compileQueryPart(parts.query),
    parts.fragment.length === 0
      ? undefined
      : compileFragmentPart(parts.fragment),
  ]) {
    if (compiled === undefined) {
      continue;
    }
    if ("reason" in compiled) {
      return compiled;
    }
    matchers.push(compiled);
  }
  return matchers;
}

function compilePathPart(
  elements: readonly TemplateElement[],
): PartMatcher | Unsupported {
  const tokens = compileTokens(elements);
  if ("reason" in tokens) {
    return tokens;
  }

  const variableCount = elements.reduce(
    (count, element) =>
      element.kind === "expression" ? count + element.variables.length : count,
    0,
  );

  // Prefers the match that leaves the fewest variables undefined, so an
  // optional expression reads text an earlier variable could also take.
  return ({ pathname }) => {
    if (decode(pathname) === undefined) {
      return undefined;
    }
    for (let budget = 0; budget <= variableCount; budget += 1) {
      const matched = matchTokens(tokens, pathname, 0, 0, {}, budget);
      if (matched) {
        return matched;
      }
    }
    return undefined;
  };
}

/**
 * `{;x}` and `{;x*}`: optional `;name=value` entries in template order. A
 * bare `;name` reads as `""`, and an exploded variable reads repeated entries
 * as a list.
 */
function compilePathStyle({ variables }: Expression): ExpressionMatcher {
  function* entry(
    text: string,
    start: number,
    name: string,
  ): Generator<ValueCandidate<string>> {
    const prefix = `;${name}`;
    if (!text.startsWith(prefix, start)) {
      return;
    }
    const position = start + prefix.length;
    if (text.startsWith("=", position)) {
      yield* valueCandidates(text, position + 1, "/;=");
    } else {
      yield { end: position, value: "" };
    }
  }

  return (text, start) =>
    readVariables(
      variables,
      start,
      ({ explode, name }, _index, position) =>
        explode
          ? lists(text, position, "", (from) => entry(text, from, name))
          : entry(text, position, name),
      () => "next",
    );
}

/**
 * The query part: literal query pairs, which must all be present, and
 * `{?x}` and `{&x}` variables read by key. Order doesn't matter, and unknown
 * keys are ignored.
 */
function compileQueryPart(elements: readonly TemplateElement[]): PartMatcher {
  const variables = elements.flatMap((element) =>
    element.kind === "expression" ? element.variables : [],
  );
  const literalPairs = queryPairs(
    elements
      .map((element) =>
        element.kind === "literal" ? encode(element.text, true) : "&",
      )
      .join(""),
  );
  const keys = new Set([
    ...literalPairs.keys(),
    ...variables.map(({ name }) => name),
  ]);

  return ({ search }) => {
    const pairs = queryPairs(search);
    for (const key of keys) {
      if (pairs.get(key)?.includes(undefined)) {
        return undefined;
      }
    }
    for (const [key, literalValues] of literalPairs) {
      const found = pairs.get(key) ?? [];
      if (!literalValues.every((value) => found.includes(value))) {
        return undefined;
      }
    }

    const values: Record<string, readonly string[] | string> = {};
    for (const { explode, name } of variables) {
      const [first, ...rest] = (pairs.get(name) ?? []).filter(isDefined);
      if (first !== undefined) {
        // Exploded variables are lists; a repeated key is too, as in parseParams.
        values[name] = explode || rest.length > 0 ? [first, ...rest] : first;
      }
    }
    return values;
  };
}

/**
 * Path or fragment elements as tokens, or why an expression's operator
 * can't be matched there.
 */
function compileTokens(
  elements: readonly TemplateElement[],
): MatchToken[] | Unsupported {
  const tokens: MatchToken[] = [];
  for (const element of elements) {
    if (element.kind === "literal") {
      tokens.push({ kind: "literal", text: encode(element.text, true) });
      continue;
    }

    const character = operatorCharacterOf.get(element.operator) ?? "";
    const compile = matchingByCharacter[character]?.compile;
    if (!compile) {
      return { reason: `the "${character}" operator is not supported` };
    }
    tokens.push({ kind: "expression", match: compile(element) });
  }
  return tokens;
}

/**
 * Compiles expressions whose values are joined by the operator's separator,
 * without names. `boundaries` are the characters no value may contain; the
 * separator is added when the expression has several variables or an
 * exploded one. Exploded variables are read as lists.
 */
function compileUnnamed(boundaries: string): ExpressionCompiler {
  return ({ operator, variables }) => {
    const { first, separator } = operator;
    const split = variables.length > 1 || variables.some((v) => v.explode);
    const stops = split ? boundaries + separator : boundaries;

    return (text, start) =>
      readVariables(
        variables,
        start,
        ({ explode }, index, position) => {
          const prefix = index === 0 ? first : separator;
          if (!text.startsWith(prefix, position)) {
            return [];
          }
          const from = position + prefix.length;
          return explode
            ? lists(text, from, separator, (item) =>
                valueCandidates(text, item, stops),
              )
            : valueCandidates(text, from, stops);
        },
        // Values fill variables in template order, so leaving one undefined
        // leaves every later one undefined too.
        (index) => (index > 0 || first !== "" ? "rest" : undefined),
      );
  };
}

/** Percent-decodes as UTF-8, or `undefined` for a malformed escape. */
function decode(text: string): string | undefined {
  try {
    return decodeURIComponent(text);
  } catch {
    return undefined;
  }
}

/** Decodes query text, or `undefined` for a malformed escape. */
function decodeQuery(text: string): string | undefined {
  return decode(text.replaceAll("+", " "));
}

function isDefined<T>(value: T | undefined): value is T {
  return value !== undefined;
}

/**
 * Splits `text` from `start` into candidate non-empty lists of `,`-separated
 * items, longest first, each item percent-decoded.
 */
function* listCandidates(
  text: string,
  start: number,
): Generator<ValueCandidate<readonly string[]>> {
  for (let end = text.length; end > start; end -= 1) {
    const items = text.slice(start, end).split(",").map(decode);
    if (items.every((item) => item !== undefined)) {
      yield { end, value: items };
    }
  }
}

/**
 * Candidate lists of one or more items from `start`, longest first: an item
 * that `item` reads, then, after `separator`, the rest of the list.
 */
function* lists(
  text: string,
  start: number,
  separator: string,
  item: (start: number) => Iterable<ValueCandidate<string>>,
): Generator<ValueCandidate<readonly string[]>> {
  for (const { end, value } of item(start)) {
    if (text.startsWith(separator, end)) {
      for (const rest of lists(text, end + separator.length, separator, item)) {
        yield { end: rest.end, value: [value, ...rest.value] };
      }
    }
    yield { end, value: [value] };
  }
}

function matchParts(
  matchers: readonly PartMatcher[],
  url: URL,
): MatchedValues | undefined {
  let values: MatchedValues | undefined = {};
  for (const matcher of matchers) {
    const found = matcher(url);
    values = found && mergeValues(values, found);
    if (values === undefined) {
      return undefined;
    }
  }
  return values;
}

/**
 * Backtracking leftmost-longest match of `tokens[index..]` against `text`
 * from `start`, leaving at most `budget` variables undefined.
 */
function matchTokens(
  tokens: readonly MatchToken[],
  text: string,
  index: number,
  start: number,
  values: MatchedValues,
  budget: number,
): MatchedValues | undefined {
  const token = tokens[index];
  if (token === undefined) {
    return start === text.length ? values : undefined;
  }

  if (token.kind === "literal") {
    return text.startsWith(token.text, start)
      ? matchTokens(
          tokens,
          text,
          index + 1,
          start + token.text.length,
          values,
          budget,
        )
      : undefined;
  }

  for (const candidate of token.match(text, start)) {
    const remaining = budget - candidate.skipped;
    const merged =
      remaining >= 0 ? mergeValues(values, candidate.values) : undefined;
    const matched =
      merged &&
      matchTokens(tokens, text, index + 1, candidate.end, merged, remaining);
    if (matched) {
      return matched;
    }
  }
  return undefined;
}

/**
 * Merges values read from different parts of a URL, or `undefined` when a
 * variable used more than once read different values.
 */
function mergeValues(
  into: MatchedValues,
  from: MatchedValues,
): MatchedValues | undefined {
  for (const [name, value] of Object.entries(from)) {
    const existing = into[name];
    if (existing !== undefined && !sameValue(existing, value)) {
      return undefined;
    }
  }
  return { ...into, ...from };
}

function partOf(operator: OperatorSpec): UrlPart {
  const character = operatorCharacterOf.get(operator) ?? "";
  return matchingByCharacter[character]?.part ?? "path";
}

/**
 * A query's values per key. `+` is a space, as in `URLSearchParams`, but a
 * value with a malformed escape is `undefined`, and a pair whose key has one
 * is left out.
 */
function queryPairs(search: string): Map<string, (string | undefined)[]> {
  const pairs = new Map<string, (string | undefined)[]>();
  for (const pair of search.replace(/^\?/u, "").split("&")) {
    if (pair === "") {
      continue;
    }
    const separator = pair.includes("=") ? pair.indexOf("=") : pair.length;
    const key = decodeQuery(pair.slice(0, separator));
    if (key !== undefined) {
      const value = decodeQuery(pair.slice(separator + 1));
      pairs.set(key, [...(pairs.get(key) ?? []), value]);
    }
  }
  return pairs;
}

/**
 * Lists the ways an expression's variables can match `text` from `start`,
 * filled in template order. `read` lists the values one variable can take
 * at a position, in order of preference. `skip` says what leaving a variable
 * undefined does: `"next"` moves on to the next variable, `"rest"` leaves
 * every later one undefined too, and `undefined` means it can't be skipped.
 */
function* readVariables(
  variables: readonly TemplateVariable[],
  start: number,
  read: (
    variable: TemplateVariable,
    index: number,
    start: number,
    values: MatchedValues,
  ) => Iterable<ValueCandidate>,
  skip: (index: number) => "next" | "rest" | undefined,
): Generator<ExpressionCandidate> {
  function* from(
    index: number,
    position: number,
    values: MatchedValues,
    skipped: number,
  ): Generator<ExpressionCandidate> {
    const variable = variables[index];
    if (variable === undefined) {
      yield { end: position, skipped, values };
      return;
    }

    for (const { end, value } of read(variable, index, position, values)) {
      yield* from(
        index + 1,
        end,
        { ...values, [variable.name]: value },
        skipped,
      );
    }
    switch (skip(index)) {
      case "next":
        yield* from(index + 1, position, values, skipped + 1);
        break;
      case "rest":
        yield {
          end: position,
          skipped: skipped + variables.length - index,
          values,
        };
        break;
      case undefined:
        break;
    }
  }

  yield* from(0, start, {}, 0);
}

/** Whether two values are both strings, or both lists, with equal content. */
function sameValue(
  a: readonly string[] | string,
  b: readonly string[] | string,
): boolean {
  if (typeof a === "string" || typeof b === "string") {
    return a === b;
  }
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

/**
 * Splits a template into its parts, or returns why they are out of order:
 * path content after a query or fragment part, or query content after a
 * fragment part.
 */
function splitParts({
  elements,
}: {
  readonly elements: readonly TemplateElement[];
}): TemplateParts | Unsupported {
  const parts: Record<UrlPart, TemplateElement[]> = {
    fragment: [],
    path: [],
    query: [],
  };
  let current: UrlPart = "path";
  let latest: UrlPart = "path";

  const place = (
    part: UrlPart,
    element: TemplateElement,
  ): undefined | Unsupported => {
    if (partOrder.indexOf(part) < partOrder.indexOf(latest)) {
      return {
        reason: `its parts are out of order, with ${part} content after a ${latest} part`,
      };
    }
    latest = part;
    parts[part].push(element);
    return undefined;
  };

  for (const element of elements) {
    if (element.kind === "expression") {
      const outOfOrder = place(partOf(element.operator), element);
      if (outOfOrder) {
        return outOfOrder;
      }
      continue;
    }

    // Each `?` or `#` starts a new piece. Literal text is never empty, so
    // neither is a piece.
    for (const piece of element.text.split(/(?=[?#])/u)) {
      if (piece.startsWith("#")) {
        current = "fragment";
      } else if (piece.startsWith("?") && current === "path") {
        current = "query";
      }
      const outOfOrder = place(current, { kind: "literal", text: piece });
      if (outOfOrder) {
        return outOfOrder;
      }
    }
  }
  return parts;
}

/**
 * Splits `text` from `start` into candidate values that run until the first
 * of `stops` (or the end), longest first, percent-decoded. Candidates that
 * cut through an escape or a UTF-8 sequence are skipped.
 */
function* valueCandidates(
  text: string,
  start: number,
  stops: string,
): Generator<ValueCandidate<string>> {
  let limit = start;
  while (limit < text.length && !stops.includes(text.charAt(limit))) {
    limit += 1;
  }

  for (let end = limit; end >= start; end -= 1) {
    const value = decode(text.slice(start, end));
    if (value !== undefined) {
      yield { end, value };
    }
  }
}
