import { encode, parseTemplate, type TemplatePart } from "./engine.js";
import { operators, type OperatorSpec } from "./operators.js";

/**
 * Values read from a URL, keyed by variable name and percent-decoded: a
 * string, or a list of strings for an exploded variable.
 */
export type MatchedValues = Readonly<
  Record<string, readonly string[] | string>
>;

/**
 * One way an expression can match the path at a given position: where its
 * text ends, the values it reads, and how many of its variables it leaves
 * undefined.
 */
export interface PathCandidate {
  readonly end: number;
  readonly skipped?: number;
  readonly values: MatchedValues;
}

/**
 * Lists the ways an expression can match the path from `start`, in order of
 * preference. Yielding longer matches first gives leftmost-longest matching.
 */
export type PathExpressionMatcher = (
  path: string,
  start: number,
) => Iterable<PathCandidate>;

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

type Expression = Extract<TemplatePart, { kind: "expression" }>;

/**
 * Compiles a path-part expression for one operator, or returns why it can't
 * be matched.
 */
type PathExpressionCompiler = (
  expression: Expression,
) => PathExpressionMatcher | Unsupported;

type PathToken =
  | { readonly kind: "expression"; readonly match: PathExpressionMatcher }
  | { readonly kind: "literal"; readonly text: string };

/** Reads one part of a URL, or `undefined` when it doesn't fit. */
type SectionMatcher = (url: URL) => MatchedValues | undefined;

/**
 * A template split into its path, query and fragment parts. Literal text
 * after `?` belongs to the query part, and after `#` to the fragment part.
 */
interface TemplateSections {
  readonly fragment: readonly TemplatePart[];
  readonly path: readonly TemplatePart[];
  readonly query: readonly TemplatePart[];
}

interface Unsupported {
  readonly reason: string;
}

/**
 * Path-part expressions, keyed by operator character. An operator without an
 * entry can't be matched.
 */
const pathExpressionCompilers: Readonly<
  Record<string, PathExpressionCompiler | undefined>
> = {
  "": compileSimple,
  ";": compilePathStyle,
  ".": compileLabel,
  "/": compileSegments,
  "+": compileReserved,
};

const operatorCharacterOf = new Map(
  Object.entries(operators).map(([character, spec]) => [spec, character]),
);

const cache = new Map<string, TemplateMatcher>();

/** The parts of a template, in the order a URL has them. */
const sectionOrder: readonly (keyof TemplateSections)[] = [
  "path",
  "query",
  "fragment",
];

/**
 * Compiles a template for URL Matching. Compiled once and cached per
 * template, as parsing is.
 */
export function compileTemplateMatcher(template: string): TemplateMatcher {
  const cached = cache.get(template);
  if (cached) {
    return cached;
  }

  const sections = splitSections(parseTemplate(template));
  const compiled = "reason" in sections ? sections : compileSections(sections);
  const matcher: TemplateMatcher =
    "reason" in compiled
      ? { reason: compiled.reason, supported: false }
      : { match: (url) => matchSections(compiled, url), supported: true };
  cache.set(template, matcher);
  return matcher;
}

/**
 * Splits `text` from `start` into candidate values that run until the first
 * of `stops` (or the end), longest first, percent-decoded. Candidates that
 * cut through an escape or a UTF-8 sequence are skipped.
 */
export function* valueCandidates(
  text: string,
  start: number,
  stops: string,
): Generator<{ readonly end: number; readonly value: string }> {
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

/**
 * The fragment part: literal text, which must equal the URL's hash, and
 * `{#x}` expressions.
 */
function compileFragment(parts: readonly TemplatePart[]): SectionMatcher {
  const tokens: PathToken[] = parts.map((part) =>
    part.kind === "literal"
      ? { kind: "literal", text: encode(part.text, true) }
      : { kind: "expression", match: fragmentExpression(part) },
  );

  return ({ hash }) =>
    decode(hash) === undefined
      ? undefined
      : matchTokens(tokens, hash, 0, 0, {}, 0);
}

/**
 * `{.x}` and `{.x*}`: optional `.`-prefixed values. A value never contains
 * `.`, so a preceding variable keeps everything up to the last dot.
 */
function compileLabel(expression: Expression): PathExpressionMatcher {
  return compileUnnamed(expression, "/.");
}

function compilePath(
  parts: readonly TemplatePart[],
): SectionMatcher | Unsupported {
  const tokens: PathToken[] = [];
  for (const part of parts) {
    if (part.kind === "literal") {
      tokens.push({ kind: "literal", text: encode(part.text, true) });
      continue;
    }

    const character = operatorCharacterOf.get(part.operator) ?? "";
    const compiled = pathExpressionCompilers[character]?.(part) ?? {
      reason: `the "${character}" operator is not supported`,
    };
    if ("reason" in compiled) {
      return compiled;
    }
    tokens.push({ kind: "expression", match: compiled });
  }

  const variableCount = parts.reduce(
    (count, part) =>
      part.kind === "expression" ? count + part.variables.length : count,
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
function compilePathStyle({ variables }: Expression): PathExpressionMatcher {
  function* entry(
    path: string,
    start: number,
    name: string,
  ): Generator<{ readonly end: number; readonly value: string }> {
    const prefix = `;${name}`;
    if (!path.startsWith(prefix, start)) {
      return;
    }
    const position = start + prefix.length;
    if (path.startsWith("=", position)) {
      yield* valueCandidates(path, position + 1, "/;=");
    } else {
      yield { end: position, value: "" };
    }
  }

  function* entries(
    path: string,
    start: number,
    name: string,
  ): Generator<{ readonly end: number; readonly value: readonly string[] }> {
    for (const { end, value } of entry(path, start, name)) {
      for (const rest of entries(path, end, name)) {
        yield { end: rest.end, value: [value, ...rest.value] };
      }
      yield { end, value: [value] };
    }
  }

  function* fromVariable(
    path: string,
    index: number,
    start: number,
    values: MatchedValues,
    skipped: number,
  ): Generator<PathCandidate> {
    const variable = variables[index];
    if (variable === undefined) {
      yield { end: start, skipped, values };
      return;
    }

    const candidates = variable.explode
      ? entries(path, start, variable.name)
      : entry(path, start, variable.name);
    for (const { end, value } of candidates) {
      yield* fromVariable(
        path,
        index + 1,
        end,
        { ...values, [variable.name]: value },
        skipped,
      );
    }
    yield* fromVariable(path, index + 1, start, values, skipped + 1);
  }

  return (path, start) => fromVariable(path, 0, start, {}, 0);
}

/**
 * The query part: literal query pairs, which must all be present, and
 * `{?x}` and `{&x}` variables read by key. Order doesn't matter, and unknown
 * keys are ignored.
 */
function compileQuery(parts: readonly TemplatePart[]): SectionMatcher {
  const variables = parts.flatMap((part) =>
    part.kind === "expression" ? part.variables : [],
  );
  const literalPairs = queryPairs(
    parts
      .map((part) => (part.kind === "literal" ? encode(part.text, true) : "&"))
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

/** `{+x}`: like `{x}`, but values may contain `/`. */
function compileReserved(expression: Expression): PathExpressionMatcher {
  return compileUnnamed(expression, "");
}

function compileSections(
  sections: TemplateSections,
): readonly SectionMatcher[] | Unsupported {
  const matchers: SectionMatcher[] = [];
  for (const compiled of [
    compilePath(sections.path),
    sections.query.length === 0 ? undefined : compileQuery(sections.query),
    sections.fragment.length === 0
      ? undefined
      : compileFragment(sections.fragment),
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

/** `{/x}` and `{/x*}`: optional `/`-prefixed segments. */
function compileSegments(expression: Expression): PathExpressionMatcher {
  return compileUnnamed(expression, "/");
}

/**
 * `{x}`, `{x,y}` and `{x*}`: comma-separated values that never contain `/`.
 */
function compileSimple(expression: Expression): PathExpressionMatcher {
  return compileUnnamed(expression, "/");
}

/**
 * Expressions whose values are joined by the operator's separator, without
 * names. `boundaries` are the characters no value may contain; the separator
 * is added when the expression has several variables or an exploded one.
 * Exploded variables are read as lists.
 */
function compileUnnamed(
  { operator, variables }: Expression,
  boundaries: string,
): PathExpressionMatcher {
  const { separator } = operator;
  const split = variables.length > 1 || variables.some((v) => v.explode);
  const stops = split ? boundaries + separator : boundaries;

  function* items(
    path: string,
    start: number,
  ): Generator<{ readonly end: number; readonly value: readonly string[] }> {
    for (const { end, value } of valueCandidates(path, start, stops)) {
      if (path.startsWith(separator, end)) {
        for (const rest of items(path, end + separator.length)) {
          yield { end: rest.end, value: [value, ...rest.value] };
        }
      }
      yield { end, value: [value] };
    }
  }

  function* fromVariable(
    path: string,
    index: number,
    start: number,
    values: MatchedValues,
  ): Generator<PathCandidate> {
    const variable = variables[index];
    if (variable === undefined) {
      yield { end: start, values };
      return;
    }

    // Values fill variables in template order, so leaving one undefined
    // leaves every later one undefined too.
    const prefix = index === 0 ? operator.first : separator;
    if (path.startsWith(prefix, start)) {
      const position = start + prefix.length;
      const candidates = variable.explode
        ? items(path, position)
        : valueCandidates(path, position, stops);
      for (const { end, value } of candidates) {
        yield* fromVariable(path, index + 1, end, {
          ...values,
          [variable.name]: value,
        });
      }
    }
    if (index > 0 || operator.first !== "") {
      yield { end: start, skipped: variables.length - index, values };
    }
  }

  return (path, start) => fromVariable(path, 0, start, {});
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

/**
 * `{#x}`: `#`, then the expression's values joined by `,`. Reserved
 * characters, including `/`, are allowed, and so is `,` in an expression's
 * only variable. An exploded variable reads a list of one or more items.
 * Without `#`, every variable is left undefined.
 */
function fragmentExpression({ variables }: Expression): PathExpressionMatcher {
  const stops = variables.length > 1 ? "," : "";

  function* matchVariables(
    text: string,
    start: number,
    index: number,
    values: MatchedValues,
  ): Generator<PathCandidate> {
    const variable = variables[index];
    if (variable === undefined) {
      yield { end: start, values };
      return;
    }

    const separator = Object.keys(values).length === 0 ? "" : ",";
    if (text.startsWith(separator, start)) {
      const from = start + separator.length;
      const candidates = variable.explode
        ? listCandidates(text, from)
        : valueCandidates(text, from, stops);
      for (const { end, value } of candidates) {
        yield* matchVariables(text, end, index + 1, {
          ...values,
          [variable.name]: value,
        });
      }
    }
    yield* matchVariables(text, start, index + 1, values);
  }

  return function* (text, start) {
    if (text.startsWith("#", start)) {
      for (const candidate of matchVariables(text, start + 1, 0, {})) {
        if (Object.keys(candidate.values).length > 0) {
          yield candidate;
        }
      }
    }
    yield { end: start, values: {} };
  };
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
): Generator<{ readonly end: number; readonly value: readonly string[] }> {
  for (let end = text.length; end > start; end -= 1) {
    const items = text.slice(start, end).split(",").map(decode);
    if (items.every((item) => item !== undefined)) {
      yield { end, value: items };
    }
  }
}

function matchSections(
  matchers: readonly SectionMatcher[],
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
 * Backtracking leftmost-longest match of `tokens[index..]` against `path`
 * from `start`, leaving at most `budget` variables undefined.
 */
function matchTokens(
  tokens: readonly PathToken[],
  path: string,
  index: number,
  start: number,
  values: MatchedValues,
  budget: number,
): MatchedValues | undefined {
  const token = tokens[index];
  if (token === undefined) {
    return start === path.length ? values : undefined;
  }

  if (token.kind === "literal") {
    return path.startsWith(token.text, start)
      ? matchTokens(
          tokens,
          path,
          index + 1,
          start + token.text.length,
          values,
          budget,
        )
      : undefined;
  }

  for (const candidate of token.match(path, start)) {
    const remaining = budget - (candidate.skipped ?? 0);
    const merged =
      remaining >= 0 ? mergeValues(values, candidate.values) : undefined;
    const matched =
      merged &&
      matchTokens(tokens, path, index + 1, candidate.end, merged, remaining);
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

/**
 * A query's values per key, decoded as `URLSearchParams` decodes them (`+` is
 * a space). A value with a malformed escape is `undefined`, and a pair whose
 * key has one is left out.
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

function sectionOf(operator: OperatorSpec): keyof TemplateSections {
  const character = operatorCharacterOf.get(operator);
  if (character === "?" || character === "&") {
    return "query";
  }
  return character === "#" ? "fragment" : "path";
}

/**
 * Splits a template into its parts, or returns why they are out of order:
 * path content after a query or fragment part, or query content after a
 * fragment part.
 */
function splitSections({
  parts,
}: {
  readonly parts: readonly TemplatePart[];
}): TemplateSections | Unsupported {
  const sections: Record<keyof TemplateSections, TemplatePart[]> = {
    fragment: [],
    path: [],
    query: [],
  };
  let current: keyof TemplateSections = "path";
  let latest: keyof TemplateSections = "path";

  const place = (
    section: keyof TemplateSections,
    part: TemplatePart,
  ): undefined | Unsupported => {
    if (sectionOrder.indexOf(section) < sectionOrder.indexOf(latest)) {
      return {
        reason: `its parts are out of order, with ${section} content after a ${latest} part`,
      };
    }
    latest = section;
    sections[section].push(part);
    return undefined;
  };

  for (const part of parts) {
    if (part.kind === "expression") {
      const outOfOrder = place(sectionOf(part.operator), part);
      if (outOfOrder) {
        return outOfOrder;
      }
      continue;
    }

    // Each `?` or `#` starts a new part; empty literal text is dropped.
    for (const piece of part.text.split(/(?=[?#])/u)) {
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
  return sections;
}
