// cspell:ignore s3cret
import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  createPathTo,
  createUrlMatcher,
  createUrlTo,
  defineRouteSet,
  type Route,
  route,
  type RouteDefinition,
  type RouteParameters,
} from "../src/index.js";

import { operators } from "./fixtures/operators.js";
import { app } from "./fixtures/route-sets.js";
import { catalog } from "./fixtures/schema-route-sets.js";

describe("createUrlMatcher", () => {
  it("matches a URL against a Route, with its Route Parameters", () => {
    const matchUrl = createUrlMatcher(app, "https://example.com");

    expect(matchUrl(app.Item, "https://example.com/items/42")).toEqual({
      data: { id: "42" },
      success: true,
    });
  });

  it("doesn't match a URL with a different path", () => {
    const matchUrl = createUrlMatcher(app, "https://example.com");

    expect(matchUrl(app.Item, "https://example.com/users/42")).toBeUndefined();
    expect(matchUrl(app.About, "https://example.com/about")).toBeUndefined();
    expect(matchUrl(app.About, "https://example.com/about/team")).toEqual({
      data: {},
      success: true,
    });
  });

  it.each([
    "http://example.com/items/42",
    "https://www.example.com/items/42",
    "https://example.com:8443/items/42",
  ])("doesn't match a URL on another Origin: %s", (url) => {
    const matchUrl = createUrlMatcher(app, "https://example.com");

    expect(matchUrl(app.Item, url)).toBeUndefined();
  });

  it("matches a URL on an Origin with an explicit port", () => {
    const matchUrl = createUrlMatcher(app, "http://localhost:3000");

    expect(matchUrl(app.Item, "http://localhost:3000/items/42")?.success).toBe(
      true,
    );
    expect(matchUrl(app.Item, "http://localhost/items/42")).toBeUndefined();
  });

  it.each(["example.com", "https://example.com/app"])(
    "rejects an invalid Origin when the URL matcher is created: %s",
    (origin) => {
      expect(() => createUrlMatcher(app, origin)).toThrow(TypeError);
    },
  );

  it("accepts a URL object", () => {
    const matchUrl = createUrlMatcher(app, "https://example.com");

    expect(matchUrl(app.Item, new URL("https://example.com/items/42"))).toEqual(
      { data: { id: "42" }, success: true },
    );
  });

  it.each(["/items/42", "items/42", "", "https://", "http://[::1"])(
    "doesn't match a relative or unparseable string, without throwing: %j",
    (url) => {
      const matchUrl = createUrlMatcher(app, "https://example.com");

      expect(matchUrl(app.Item, url)).toBeUndefined();
    },
  );
});

describe("simple variables", () => {
  const matchUrl = createUrlMatcher(app, "https://example.com");

  it.each(["https://example.com/items/1/edit", "https://example.com/items/1/"])(
    "never span a slash: %s",
    (url) => {
      expect(matchUrl(app.Item, url)).toBeUndefined();
    },
  );

  it("ignore the query and hash", () => {
    expect(
      matchUrl(app.Item, "https://example.com/items/42?utm_source=x#top"),
    ).toEqual({ data: { id: "42" }, success: true });
  });

  it("accept raw sub-delimiters", () => {
    expect(matchUrl(app.Item, "https://example.com/items/a:b@c!d")).toEqual({
      data: { id: "a:b@c!d" },
      success: true,
    });
  });

  it("are percent-decoded as UTF-8", () => {
    expect(
      matchUrl(app.Item, "https://example.com/items/a%20b%2Fc%C3%A9"),
    ).toEqual({ data: { id: "a b/cé" }, success: true });
    expect(matchUrl(app.Item, "https://example.com/items/é")).toEqual({
      data: { id: "é" },
      success: true,
    });
  });

  it.each([
    "https://example.com/items/50%",
    "https://example.com/items/%zz",
    "https://example.com/items/%C3",
    "https://example.com/items/%FF",
  ])("don't match with a malformed escape: %s", (url) => {
    expect(matchUrl(app.Item, url)).toBeUndefined();
  });

  it("report an empty value as invalid Route Parameters", () => {
    expect(matchUrl(app.Item, "https://example.com/items/")).toEqual({
      issues: [{ message: "must not be empty", path: ["id"] }],
      success: false,
    });
  });

  it("match several variables between literals", () => {
    expect(
      matchUrl(app.ItemReview, "https://example.com/items/7/reviews/9"),
    ).toEqual({ data: { itemId: "7", reviewId: "9" }, success: true });
  });
});

describe("ambiguous splits", () => {
  const files = defineRouteSet("files", {
    Pair: route("/{a}{b}"),
    Version: route("/v/{name}-{version}"),
  });
  const matchUrl = createUrlMatcher(files, "https://example.com");

  it("give each variable, left to right, the longest text that still matches", () => {
    expect(matchUrl(files.Version, "https://example.com/v/a-b-c")).toEqual({
      data: { name: "a-b", version: "c" },
      success: true,
    });
  });

  it("leave a later variable empty when an earlier one can take everything", () => {
    expect(matchUrl(files.Pair, "https://example.com/ab")).toEqual({
      issues: [{ message: "must not be empty", path: ["b"] }],
      success: false,
    });
  });

  it("compare literals in encoded form, so an escaped literal doesn't match it", () => {
    expect(
      matchUrl(files.Version, "https://example.com/v/a%2Db"),
    ).toBeUndefined();
    expect(matchUrl(files.Version, "https://example.com/v/a%2D-b")).toEqual({
      data: { name: "a-", version: "b" },
      success: true,
    });
  });
});

describe("fragment expressions", () => {
  const docs = defineRouteSet("docs", {
    Guide: route("/guide{#section}"),
    Pair: route("/pair{#x,y}"),
    Path: route("/path{#steps*}"),
  });
  const matchUrl = createUrlMatcher(docs, "https://example.com");

  it("read the hash", () => {
    expect(matchUrl(docs.Guide, "https://example.com/guide#intro")).toEqual({
      data: { section: "intro" },
      success: true,
    });
  });

  it("read the hash percent-decoded, with reserved characters including a slash", () => {
    expect(
      matchUrl(docs.Guide, "https://example.com/guide#a/b?c#d,e:f%20g%C3%A9"),
    ).toEqual({ data: { section: "a/b?c#d,e:f gé" }, success: true });
    expect(matchUrl(docs.Guide, "https://example.com/guide#a b")).toEqual({
      data: { section: "a b" },
      success: true,
    });
  });

  it.each(["https://example.com/guide", "https://example.com/guide#"])(
    "leave the variable undefined for a missing or empty hash: %s",
    (url) => {
      expect(matchUrl(docs.Guide, url)).toEqual({ data: {}, success: true });
    },
  );

  it.each(["https://example.com/guide#50%", "https://example.com/guide#%C3"])(
    "don't match with a malformed escape: %s",
    (url) => {
      expect(matchUrl(docs.Guide, url)).toBeUndefined();
    },
  );

  it("still match the path", () => {
    expect(matchUrl(docs.Guide, "https://example.com/other#intro")).toBe(
      undefined,
    );
  });

  it("read an exploded variable as a comma-separated list", () => {
    expect(matchUrl(docs.Path, "https://example.com/path#a,b%2Cc,d/e")).toEqual(
      { data: { steps: ["a", "b,c", "d/e"] }, success: true },
    );
    expect(matchUrl(docs.Path, "https://example.com/path#a")).toEqual({
      data: { steps: ["a"] },
      success: true,
    });
    expect(matchUrl(docs.Path, "https://example.com/path")).toEqual({
      data: {},
      success: true,
    });
  });

  it("split several variables on commas, filling them left to right", () => {
    expect(matchUrl(docs.Pair, "https://example.com/pair#1,2")).toEqual({
      data: { x: "1", y: "2" },
      success: true,
    });
    expect(matchUrl(docs.Pair, "https://example.com/pair#1")).toEqual({
      data: { x: "1" },
      success: true,
    });
    expect(
      matchUrl(docs.Pair, "https://example.com/pair#1,2,3"),
    ).toBeUndefined();
  });
});

describe("literal fragments", () => {
  const docs = defineRouteSet("docs", {
    Reviews: route("/items/{id}#reviews"),
  });
  const matchUrl = createUrlMatcher(docs, "https://example.com");

  it("must equal the hash", () => {
    expect(
      matchUrl(docs.Reviews, "https://example.com/items/7#reviews"),
    ).toEqual({ data: { id: "7" }, success: true });
  });

  it.each([
    "https://example.com/items/7",
    "https://example.com/items/7#",
    "https://example.com/items/7#review",
    "https://example.com/items/7#reviews2",
    "https://example.com/items/7#%72eviews",
  ])("doesn't match any other hash: %s", (url) => {
    expect(matchUrl(docs.Reviews, url)).toBeUndefined();
  });
});

describe("query and fragment parts together", () => {
  const pages = defineRouteSet("pages", {
    Page: route("/a{?q}{#h}"),
    Reviews: route("/items/{id}?view=full#reviews"),
  });
  const matchUrl = createUrlMatcher(pages, "https://example.com");

  it.each([
    ["https://example.com/a?q=1#top", { h: "top", q: "1" }],
    ["https://example.com/a?utm_source=email&q=1#top", { h: "top", q: "1" }],
    ["https://example.com/a?q=1", { q: "1" }],
    ["https://example.com/a#top", { h: "top" }],
    ["https://example.com/a", {}],
  ])("read the query and the hash: %s", (url, data) => {
    expect(matchUrl(pages.Page, url)).toEqual({ data, success: true });
  });

  it("read a `?` in the hash as part of the fragment, not the query", () => {
    expect(matchUrl(pages.Page, "https://example.com/a#top?q=1")).toEqual({
      data: { h: "top?q=1" },
      success: true,
    });
  });

  it("match literal query text and a literal fragment", () => {
    expect(
      matchUrl(pages.Reviews, "https://example.com/items/7?view=full#reviews"),
    ).toEqual({ data: { id: "7" }, success: true });
    expect(
      matchUrl(pages.Reviews, "https://example.com/items/7?view=full"),
    ).toBeUndefined();
    expect(
      matchUrl(pages.Reviews, "https://example.com/items/7#reviews"),
    ).toBeUndefined();
  });
});

describe("query and continuation variables", () => {
  const search = defineRouteSet("search", {
    Results: route("/search{?q,page}"),
  });
  const matchUrl = createUrlMatcher(search, "https://example.com");

  it("are read by key, in any order, ignoring unknown keys", () => {
    expect(
      matchUrl(
        search.Results,
        "https://example.com/search?utm_source=email&page=2&q=lamp",
      ),
    ).toEqual({ data: { page: "2", q: "lamp" }, success: true });
    expect(matchUrl(search.Results, "https://example.com/search")).toEqual({
      data: {},
      success: true,
    });
  });

  it("require every literal query pair, in any order", () => {
    const account = defineRouteSet("account", {
      Settings: route("/account.php?action=settings&view=full{&tab}"),
    });
    const matchAccount = createUrlMatcher(account, "https://example.com");

    expect(
      matchAccount(
        account.Settings,
        "https://example.com/account.php?tab=email&view=full&action=settings",
      ),
    ).toEqual({ data: { tab: "email" }, success: true });
    expect(
      matchAccount(
        account.Settings,
        "https://example.com/account.php?action=settings&tab=email",
      ),
    ).toBeUndefined();
    expect(
      matchAccount(
        account.Settings,
        "https://example.com/account.php?action=profile&view=full",
      ),
    ).toBeUndefined();
  });

  it("decode values and literal pairs as URLSearchParams does", () => {
    const pages = defineRouteSet("pages", {
      Find: route("/find?scope=all+items{&q}"),
    });
    const matchPage = createUrlMatcher(pages, "https://example.com");

    expect(
      matchPage(
        pages.Find,
        "https://example.com/find?q=red+lamp%21&scope=all%20items",
      ),
    ).toEqual({ data: { q: "red lamp!" }, success: true });
  });

  it("read an exploded variable as a list from repeated keys", () => {
    const tagged = defineRouteSet("tagged", {
      Search: route("/search{?q,tags*}"),
    });
    const matchTagged = createUrlMatcher(tagged, "https://example.com");

    expect(
      matchTagged(
        tagged.Search,
        "https://example.com/search?utm_source=email&tags=new&q=red+lamp&tags=sale",
      ),
    ).toEqual({
      data: { q: "red lamp", tags: ["new", "sale"] },
      success: true,
    });
    expect(
      matchTagged(tagged.Search, "https://example.com/search?tags=new"),
    ).toEqual({ data: { tags: ["new"] }, success: true });
    expect(
      matchTagged(tagged.Search, "https://example.com/search?tags=a,b"),
    ).toEqual({ data: { tags: ["a,b"] }, success: true });
  });

  it.each([
    "https://example.com/search?q=50%",
    "https://example.com/search?q=%zz",
    "https://example.com/search?q=%FF",
    "https://example.com/search?q=ok&q=%C3",
  ])("don't match with a malformed escape in a value they read: %s", (url) => {
    expect(matchUrl(search.Results, url)).toBeUndefined();
  });

  it("ignore a malformed escape in an unknown key", () => {
    expect(
      matchUrl(search.Results, "https://example.com/search?ref=50%&q=lamp"),
    ).toEqual({ data: { q: "lamp" }, success: true });
  });

  it("combine with path variables, and must agree with them", () => {
    const matchOperator = createUrlMatcher(operators, "https://example.com");

    expect(
      matchOperator(operators.Mixed, "https://example.com/items/7?q=lamp"),
    ).toEqual({ data: { id: "7", q: "lamp" }, success: true });
    expect(
      matchOperator(operators.Shared, "https://example.com/search/lamp?q=lamp"),
    ).toEqual({ data: { q: "lamp" }, success: true });
    expect(
      matchOperator(operators.Shared, "https://example.com/search/lamp?q=desk"),
    ).toBeUndefined();
  });

  it("must agree with path variables as lists, not just as text", () => {
    const search = defineRouteSet("search", {
      Exploded: route("/search{/q*}{?q*}"),
      Mixed: route("/search/{q}{?q*}"),
    });
    const matchUrl = createUrlMatcher(search, "https://example.com");

    expect(
      matchUrl(
        search.Mixed,
        "https://example.com/search/lamp,desk?q=lamp&q=desk",
      ),
    ).toBeUndefined();
    expect(
      matchUrl(
        search.Exploded,
        "https://example.com/search/lamp/desk?q=lamp&q=desk",
      ),
    ).toEqual({ data: { q: ["lamp", "desk"] }, success: true });
    expect(
      matchUrl(
        search.Exploded,
        "https://example.com/search/lamp?q=lamp&q=desk",
      ),
    ).toBeUndefined();
  });

  it("pass only the template's variables to a schema", () => {
    const listings = defineRouteSet("listings", {
      List: route("/list{?page,tags*}", {
        params: z.strictObject({
          page: z.coerce.number().int(),
          tags: z.array(z.string()).optional(),
        }),
      }),
    });
    const matchListing = createUrlMatcher(listings, "https://example.com");

    expect(
      matchListing(
        listings.List,
        "https://example.com/list?utm_source=email&page=3&tags=new",
      ),
    ).toEqual({ data: { page: 3, tags: ["new"] }, success: true });
  });

  it("report a repeated key for a non-exploded variable as invalid Route Parameters", () => {
    expect(
      matchUrl(search.Results, "https://example.com/search?q=a&q=b"),
    ).toEqual({
      issues: [expect.objectContaining({ path: ["q"] })],
      success: false,
    });
  });
});

describe("Routes with a schema", () => {
  const matchUrl = createUrlMatcher(catalog, "https://example.com");

  it("coerce and validate the matched values as parseParams does", () => {
    const users = defineRouteSet("users", {
      User: route("/users/{userId}", {
        params: z.strictObject({ userId: z.coerce.number().int() }),
      }),
    });
    const matchUser = createUrlMatcher(users, "https://example.com");

    expect(
      matchUser(users.User, "https://example.com/users/42?utm_source=email"),
    ).toEqual({ data: { userId: 42 }, success: true });
    expect(matchUser(users.User, "https://example.com/users/abc")).toEqual({
      issues: [expect.objectContaining({ path: ["userId"] })],
      success: false,
    });
  });

  it("report schema issues without matching values", () => {
    const result = matchUrl(catalog.Search, "https://example.com/search/%20");

    expect(result).toEqual({
      issues: [expect.objectContaining({ path: ["term"] })],
      success: false,
    });
  });
});

describe("templates with parts out of order", () => {
  const unordered = defineRouteSet("unordered", {
    FragmentExpressionThenPathExpression: route("/items{#top}{id}"),
    FragmentExpressionThenPathLiteral: route("/items{#top}/more"),
    FragmentExpressionThenQueryExpression: route("/items{#top}{?view}"),
    FragmentExpressionThenQueryLiteral: route("/items{#top}?view=list"),
    FragmentLiteralThenPathExpression: route("/items#{section}"),
    FragmentLiteralThenQueryExpression: route("/items#top{&view}"),
    QueryExpressionThenPathExpression: route("/items{?view}{id}"),
    QueryExpressionThenPathLiteral: route("/items{?view}/more"),
    QueryLiteralThenPathExpression: route("/items?view=list{/id}"),
    QueryLiteralThenSimpleExpression: route("/items?view={view}"),
  });
  // Type-erased, as a JavaScript caller would pass them.
  const erased = (
    definition: Route<RouteDefinition, string, "unordered">,
  ): Route<RouteDefinition, string, "unordered"> => definition;
  const matchUrl = createUrlMatcher(unordered, "https://example.com");

  it.each([
    ["FragmentExpressionThenPathExpression", "path", "fragment"],
    ["FragmentExpressionThenPathLiteral", "path", "fragment"],
    ["FragmentExpressionThenQueryExpression", "query", "fragment"],
    ["FragmentExpressionThenQueryLiteral", "query", "fragment"],
    ["FragmentLiteralThenPathExpression", "path", "fragment"],
    ["FragmentLiteralThenQueryExpression", "query", "fragment"],
    ["QueryExpressionThenPathExpression", "path", "query"],
    ["QueryExpressionThenPathLiteral", "path", "query"],
    ["QueryLiteralThenPathExpression", "path", "query"],
    ["QueryLiteralThenSimpleExpression", "path", "query"],
  ] as const)(
    "throw a TypeError naming the Route and Route Set on first match: %s",
    (name, later, earlier) => {
      expect(() =>
        matchUrl(erased(unordered[name]), "https://example.com/items"),
      ).toThrow(
        new TypeError(
          `Route "${name}" in Route Set "unordered" can't be used for URL Matching: its parts are out of order, with ${later} content after a ${earlier} part`,
        ),
      );
    },
  );

  it("are still built", () => {
    const pathTo = createPathTo(unordered);

    expect(pathTo(unordered.QueryExpressionThenPathLiteral, {})).toBe(
      "/items/more",
    );
    expect(
      pathTo(unordered.FragmentExpressionThenQueryLiteral, { top: "a" }),
    ).toBe("/items#a?view=list");
  });

  it("aren't reported for parts in order", () => {
    const ordered = defineRouteSet("ordered", {
      FragmentText: route("/items#top?view=list/more"),
      QueryText: route("/items?view=list/more{&page}&sort=name{#top}"),
      Repeated: route("/items{?view}{?page}{#top}{#bottom}"),
    });
    const matchOrdered = createUrlMatcher(ordered, "https://example.com");

    for (const orderedRoute of [
      ordered.FragmentText,
      ordered.QueryText,
      ordered.Repeated,
    ]) {
      expect(() =>
        matchOrdered(orderedRoute, "https://example.com/items"),
      ).not.toThrow();
    }
  });
});

describe("messages", () => {
  it("never include a value from the URL", () => {
    const secrets = defineRouteSet("secrets", {
      Token: route("/tokens/{token}", {
        params: z.object({ token: z.string().length(4) }),
      }),
      Tokens: route("/tokens/{+token}"),
    });
    const matchUrl = createUrlMatcher(secrets, "https://example.com");
    const result = matchUrl(secrets.Token, "https://example.com/tokens/s3cret");

    expect(result?.success).toBe(false);
    expect(JSON.stringify(result)).not.toMatch(/s3cret/);
    expect(() =>
      matchUrl(secrets.Tokens, "https://example.com/tokens/s3cret"),
    ).not.toThrow(/s3cret/);
  });
});

describe("simple expressions with several or exploded variables", () => {
  const shapes = defineRouteSet("shapes", {
    List: route("/list/{ids*}"),
    Size: route("/size/{x,y}"),
  });
  const matchUrl = createUrlMatcher(shapes, "https://example.com");

  it("split on commas", () => {
    expect(matchUrl(shapes.Size, "https://example.com/size/1,2")).toEqual({
      data: { x: "1", y: "2" },
      success: true,
    });
  });

  it("leave later variables undefined when values run out", () => {
    expect(matchUrl(shapes.Size, "https://example.com/size/1")).toEqual({
      issues: [{ message: "is required", path: ["y"] }],
      success: false,
    });
    expect(
      matchUrl(shapes.Size, "https://example.com/size/1,2,3"),
    ).toBeUndefined();
  });

  it("read exploded variables as lists", () => {
    expect(matchUrl(shapes.List, "https://example.com/list/1,a%2Cb,3")).toEqual(
      { data: { ids: ["1", "a,b", "3"] }, success: true },
    );
    expect(matchUrl(shapes.List, "https://example.com/list/1")).toEqual({
      data: { ids: ["1"] },
      success: true,
    });
  });
});

describe("reserved expressions", () => {
  const files = defineRouteSet("files", {
    File: route("/files/{+path}"),
    Raw: route("/files/{+path}/raw"),
  });
  const matchUrl = createUrlMatcher(files, "https://example.com");

  it("may span a slash", () => {
    expect(matchUrl(files.File, "https://example.com/files/a/b/c.txt")).toEqual(
      { data: { path: "a/b/c.txt" }, success: true },
    );
    expect(matchUrl(files.Raw, "https://example.com/files/a/b/raw")).toEqual({
      data: { path: "a/b" },
      success: true,
    });
  });

  it("prefer a following optional expression over a longer value", () => {
    const typed = defineRouteSet("typed", {
      File: route("/files/{+path}{.ext}", {
        params: z.object({ ext: z.string().optional(), path: z.string() }),
      }),
    });
    const matchTyped = createUrlMatcher(typed, "https://example.com");

    expect(
      matchTyped(typed.File, "https://example.com/files/a.b/c.tar.gz"),
    ).toEqual({ data: { ext: "gz", path: "a.b/c.tar" }, success: true });
    expect(matchTyped(typed.File, "https://example.com/files/a.b/c")).toEqual({
      data: { path: "a.b/c" },
      success: true,
    });
  });

  it("never span the query or hash", () => {
    expect(
      matchUrl(files.File, "https://example.com/files/a/b?c=d#e/f"),
    ).toEqual({ data: { path: "a/b" }, success: true });
  });

  it("are percent-decoded", () => {
    expect(
      matchUrl(files.File, "https://example.com/files/a%2Fb%20c:d"),
    ).toEqual({ data: { path: "a/b c:d" }, success: true });
  });
});

describe("path segment expressions", () => {
  const docs = defineRouteSet("docs", {
    Optional: route("/x{/a}{/b}", {
      params: z.object({ a: z.string().optional(), b: z.string().optional() }),
    }),
    Sections: route("/docs{/sections*}", {
      params: z.object({ sections: z.array(z.string()).optional() }),
    }),
    Segments: route("/docs{/section,page}"),
  });
  const matchUrl = createUrlMatcher(docs, "https://example.com");

  it("match `/`-prefixed segments", () => {
    expect(matchUrl(docs.Segments, "https://example.com/docs/a/b")).toEqual({
      data: { page: "b", section: "a" },
      success: true,
    });
    expect(
      matchUrl(docs.Segments, "https://example.com/docs/a/b/c"),
    ).toBeUndefined();
  });

  it("treat each variable as optional, as building does", () => {
    expect(matchUrl(docs.Optional, "https://example.com/x/1")).toEqual({
      data: { a: "1" },
      success: true,
    });
    expect(matchUrl(docs.Optional, "https://example.com/x")).toEqual({
      data: {},
      success: true,
    });
    expect(matchUrl(docs.Optional, "https://example.com/x/1/2")).toEqual({
      data: { a: "1", b: "2" },
      success: true,
    });
  });

  it("report a missing value of a template-only Route as invalid", () => {
    expect(matchUrl(docs.Segments, "https://example.com/docs/a")).toEqual({
      issues: [{ message: "is required", path: ["page"] }],
      success: false,
    });
  });

  it("report an empty segment as invalid Route Parameters", () => {
    expect(matchUrl(docs.Segments, "https://example.com/docs//b")).toEqual({
      issues: [{ message: "must not be empty", path: ["section"] }],
      success: false,
    });
  });

  it("read exploded variables as lists of any length", () => {
    expect(
      matchUrl(docs.Sections, "https://example.com/docs/a/b%2Fc/d"),
    ).toEqual({ data: { sections: ["a", "b/c", "d"] }, success: true });
    expect(matchUrl(docs.Sections, "https://example.com/docs")).toEqual({
      data: {},
      success: true,
    });
  });
});

describe("label expressions", () => {
  const reports = defineRouteSet("reports", {
    Archive: route("/archive{.parts*}"),
    Report: route("/reports/{id}{.format}", {
      params: z.object({ format: z.string().optional(), id: z.string() }),
    }),
  });
  const matchUrl = createUrlMatcher(reports, "https://example.com");

  it("take the text after the last dot, leaving the rest to the preceding variable", () => {
    expect(
      matchUrl(reports.Report, "https://example.com/reports/7.tar.csv"),
    ).toEqual({
      data: { format: "csv", id: "7.tar" },
      success: true,
    });
  });

  it("are optional", () => {
    expect(matchUrl(reports.Report, "https://example.com/reports/7")).toEqual({
      data: { id: "7" },
      success: true,
    });
  });

  it("never span a slash", () => {
    expect(
      matchUrl(reports.Report, "https://example.com/reports/7.a/b"),
    ).toBeUndefined();
  });

  it("read exploded variables as lists", () => {
    expect(
      matchUrl(reports.Archive, "https://example.com/archive.tar.gz"),
    ).toEqual({ data: { parts: ["tar", "gz"] }, success: true });
  });
});

describe("path-style expressions", () => {
  const maps = defineRouteSet("maps", {
    Filters: route("/items{;tags*}", {
      params: z.object({ tags: z.array(z.string()).optional() }),
    }),
    Point: route("/map{;lat,lng}", {
      params: z.object({
        lat: z.string().optional(),
        lng: z.string().optional(),
      }),
    }),
    Required: route("/items{;id,mode}"),
  });
  const matchUrl = createUrlMatcher(maps, "https://example.com");

  it("match `;name=value` entries in template order", () => {
    expect(
      matchUrl(maps.Point, "https://example.com/map;lat=1.5;lng=a%3Bb"),
    ).toEqual({
      data: { lat: "1.5", lng: "a;b" },
      success: true,
    });
    expect(
      matchUrl(maps.Point, "https://example.com/map;lng=2;lat=1"),
    ).toBeUndefined();
  });

  it("treat each variable as optional", () => {
    expect(matchUrl(maps.Point, "https://example.com/map;lng=2")).toEqual({
      data: { lng: "2" },
      success: true,
    });
    expect(matchUrl(maps.Point, "https://example.com/map")).toEqual({
      data: {},
      success: true,
    });
    expect(matchUrl(maps.Required, "https://example.com/items;id=1")).toEqual({
      issues: [{ message: "is required", path: ["mode"] }],
      success: false,
    });
  });

  it("read a bare `;name` as an empty value", () => {
    expect(matchUrl(maps.Point, "https://example.com/map;lat;lng=2")).toEqual({
      data: { lat: "", lng: "2" },
      success: true,
    });
    expect(
      matchUrl(maps.Required, "https://example.com/items;id;mode=a"),
    ).toEqual({
      issues: [{ message: "must not be empty", path: ["id"] }],
      success: false,
    });
  });

  it("don't match an unknown entry", () => {
    expect(
      matchUrl(maps.Point, "https://example.com/map;lat=1;zoom=3"),
    ).toBeUndefined();
    expect(
      matchUrl(maps.Point, "https://example.com/map;latitude=1"),
    ).toBeUndefined();
  });

  it("never span a slash", () => {
    expect(
      matchUrl(maps.Point, "https://example.com/map;lat=1/2"),
    ).toBeUndefined();
  });

  it("read exploded variables as lists of repeated entries", () => {
    expect(
      matchUrl(maps.Filters, "https://example.com/items;tags=a;tags;tags=c"),
    ).toEqual({ data: { tags: ["a", "", "c"] }, success: true });
  });
});

describe("round trips", () => {
  // Widened, as `cases` checks each Route's params.
  const buildUrl = createUrlTo(operators, "https://example.com") as (
    route: Route,
    params: unknown,
  ) => string;
  const matchUrl = createUrlMatcher(operators, "https://example.com");

  // Values with characters the builder escapes, for every Route in the
  // fixture. Each Route's values come back as they went in.
  const cases: {
    [Name in keyof typeof operators & string]: RouteParameters<
      (typeof operators)[Name]
    >[];
  } = {
    AddressBook: [{}, { page: "2", sort: "name desc & id" }],
    File: [{ path: "/a b/c+d:e@f!" }],
    Label: [{ format: "tar gz" }],
    Matrix: [{ id: "1;2", mode: "a=b c" }],
    Mixed: [{ id: "a/b?c" }, { id: "7", q: "red+lamp & more" }],
    Results: [{}, { page: "1", q: "50% off #1" }],
    Section: [{}, { section: "setup/install #2" }],
    Segments: [{ page: "a,b", section: "é ü" }],
    Shared: [{ q: "a b/c" }],
  };

  it.each(
    Object.entries(cases).flatMap(([name, values]) =>
      values.map((params) => [name, params] as const),
    ),
  )(
    "match %s with the Route Parameters it was built from: %j",
    (name, params) => {
      const routeToMatch = operators[name as keyof typeof cases];
      const url = buildUrl(routeToMatch, params);

      expect(matchUrl(routeToMatch, url)).toEqual({
        data: params,
        success: true,
      });
    },
  );
});

describe("values that don't round-trip", () => {
  const lossy = defineRouteSet("lossy", {
    Docs: route("/docs{/path*}"),
    File: route("/files/{+path}"),
    Report: route("/reports/{id}{.format}"),
  });
  const urlTo = createUrlTo(lossy, "https://example.com");
  const matchUrl = createUrlMatcher(lossy, "https://example.com");

  it("decode a reserved value's `%2F` to `/`", () => {
    const url = urlTo(lossy.File, { path: "a%2Fb" });

    expect(url).toBe("https://example.com/files/a%2Fb");
    expect(matchUrl(lossy.File, url)).toEqual({
      data: { path: "a/b" },
      success: true,
    });
  });

  it("give everything before a label value's last dot to the preceding variable", () => {
    const url = urlTo(lossy.Report, { format: "tar.gz", id: "7" });

    expect(url).toBe("https://example.com/reports/7.tar.gz");
    expect(matchUrl(lossy.Report, url)).toEqual({
      data: { format: "gz", id: "7.tar" },
      success: true,
    });
  });

  it("read a record as a list", () => {
    const url = urlTo(lossy.Docs, { path: { a: "1", b: "2" } });

    expect(url).toBe("https://example.com/docs/a=1/b=2");
    expect(matchUrl(lossy.Docs, url)).toEqual({
      data: { path: ["a=1", "b=2"] },
      success: true,
    });
  });
});
