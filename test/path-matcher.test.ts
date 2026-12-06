// cspell:ignore s3cret
import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  createPathMatcher,
  defineRouteSet,
  type Route,
  route,
  type RouteDefinition,
} from "../src/index.js";

import { app } from "./fixtures/route-sets.js";

describe("createPathMatcher", () => {
  it("matches a path against a Route, with its Route Parameters", () => {
    const matchPath = createPathMatcher(app);

    expect(matchPath(app.Item, "/items/42")).toEqual({
      data: { id: "42" },
      success: true,
    });
  });

  it("doesn't match a path that doesn't fit the template", () => {
    const matchPath = createPathMatcher(app);

    expect(matchPath(app.Item, "/users/42")).toBeUndefined();
    expect(matchPath(app.Item, "/items/42/edit")).toBeUndefined();
    expect(matchPath(app.About, "/about")).toBeUndefined();
  });

  it("reports a path that fits the template with invalid Route Parameters", () => {
    const matchPath = createPathMatcher(app);

    expect(matchPath(app.Item, "/items/")).toEqual({
      issues: [{ message: "must not be empty", path: ["id"] }],
      success: false,
    });
  });

  it.each([
    "https://example.com/items/42",
    "http://path.invalid/items/42",
    "//example.com/items/42",
    "///items/42",
    "/\\example.com/items/42",
    "\\/example.com/items/42",
    "/\t/example.com/items/42",
    "/\n\\example.com/items/42",
    "items/42",
    "./items/42",
    "",
    " /items/42",
    "http://[::1",
  ])(
    "doesn't match anything but a root-relative path, without throwing: %j",
    (path) => {
      const matchPath = createPathMatcher(app);

      expect(matchPath(app.Item, path)).toBeUndefined();
    },
  );
});

describe("query and fragment parts", () => {
  const docs = defineRouteSet("docs", {
    Guide: route("/guide{?page}{#section}"),
    Item: route("/items/{id}"),
  });
  const matchPath = createPathMatcher(docs);

  it("are ignored unless the template reads them", () => {
    expect(matchPath(docs.Item, "/items/42?tab=1#top")).toEqual({
      data: { id: "42" },
      success: true,
    });
  });

  it("are read when the template has query and fragment parts", () => {
    expect(
      matchPath(docs.Guide, "/guide?utm_source=email&page=2#intro"),
    ).toEqual({
      data: { page: "2", section: "intro" },
      success: true,
    });
    expect(matchPath(docs.Guide, "/guide")).toEqual({
      data: {},
      success: true,
    });
  });

  it("don't match with a malformed escape in a key the template reads", () => {
    expect(matchPath(docs.Guide, "/guide?page=%zz")).toBeUndefined();
  });
});

describe("normalization", () => {
  it.each([
    "/items/7/../42",
    "/items/./42",
    "/other/../items/42",
    "/items\\42",
  ])("reads a path as a URL's path is read: %j", (path) => {
    const matchPath = createPathMatcher(app);

    expect(matchPath(app.Item, path)).toEqual({
      data: { id: "42" },
      success: true,
    });
  });
});

describe("Routes with a schema", () => {
  const users = defineRouteSet("users", {
    Docs: route("/docs{/section}", {
      params: z.strictObject({ section: z.string().optional() }),
    }),
    User: route("/users/{userId}{?tab}", {
      params: z.strictObject({
        tab: z.string().optional(),
        userId: z.coerce.number().int(),
      }),
    }),
  });
  const matchPath = createPathMatcher(users);

  it("coerce and validate the matched values as parseParams does", () => {
    expect(matchPath(users.User, "/users/42")).toEqual({
      data: { userId: 42 },
      success: true,
    });
    expect(matchPath(users.User, "/users/abc")).toEqual({
      issues: [expect.objectContaining({ path: ["userId"] })],
      success: false,
    });
  });

  it("see only the template's variables", () => {
    expect(
      matchPath(users.User, "/users/42?tab=posts&utm_source=email"),
    ).toEqual({ data: { tab: "posts", userId: 42 }, success: true });
  });

  it("get undefined for a missing path variable they mark optional", () => {
    expect(matchPath(users.Docs, "/docs")).toEqual({
      data: { section: undefined },
      success: true,
    });
  });
});

describe("templates with parts out of order", () => {
  const unordered = defineRouteSet("unordered", {
    QueryExpressionThenPathLiteral: route("/items{?view}/more"),
  });
  // Type-erased, as a JavaScript caller would pass it.
  const erased: Route<RouteDefinition, string, "unordered"> =
    unordered.QueryExpressionThenPathLiteral;
  const matchPath = createPathMatcher(unordered);

  it.each(["/items", "https://example.com/items"])(
    "throw a TypeError naming the Route and Route Set, for any input: %j",
    (path) => {
      expect(() => matchPath(erased, path)).toThrow(
        new TypeError(
          'Route "QueryExpressionThenPathLiteral" in Route Set "unordered" can\'t be used for Path Matching: its parts are out of order, with path content after a query part',
        ),
      );
    },
  );
});

describe("messages", () => {
  it("never include a value from the path", () => {
    const secrets = defineRouteSet("secrets", {
      Token: route("/tokens/{token}", {
        params: z.object({ token: z.string().length(4) }),
      }),
      Tokens: route("/tokens/{+token}{?view}/more"),
    });
    const matchPath = createPathMatcher(secrets);
    const result = matchPath(secrets.Token, "/tokens/s3cret");

    expect(result?.success).toBe(false);
    expect(JSON.stringify(result)).not.toMatch(/s3cret/);
    expect(() =>
      matchPath(
        secrets.Tokens as Route<RouteDefinition, string, "secrets">,
        "/tokens/s3cret/more",
      ),
    ).toThrow(TypeError);
    expect(() =>
      matchPath(
        secrets.Tokens as Route<RouteDefinition, string, "secrets">,
        "/tokens/s3cret/more",
      ),
    ).not.toThrow(/s3cret/);
  });
});
