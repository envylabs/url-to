// cspell:ignore s3cret
import { describe, expect, it } from "vitest";

import { z } from "zod";

import { createUrlMatcher, defineRouteSet, route } from "../src/index.js";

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

describe("unsupported templates", () => {
  const matchUrl = createUrlMatcher(operators, "https://example.com");

  it.each([
    ["File", operators.File],
    ["Label", operators.Label],
    ["Matrix", operators.Matrix],
    ["Mixed", operators.Mixed],
    ["Results", operators.Results],
    ["Section", operators.Section],
    ["Segments", operators.Segments],
    ["AddressBook", operators.AddressBook],
  ] as const)(
    "throw a TypeError naming the Route and Route Set on first match: %s",
    (name, unsupported) => {
      expect(() => matchUrl(unsupported, "https://other.test/")).toThrow(
        new RegExp(
          `^Route "${name}" in Route Set "operators" can't be used for URL Matching: `,
        ),
      );
    },
  );

  it("throw for a simple expression with several or exploded variables", () => {
    const shapes = defineRouteSet("shapes", {
      List: route("/list/{ids*}"),
      Size: route("/size/{x,y}"),
    });
    const matchShape = createUrlMatcher(shapes, "https://example.com");

    expect(() =>
      matchShape(shapes.Size, "https://example.com/size/1,2"),
    ).toThrow(TypeError);
    expect(() => matchShape(shapes.List, "https://example.com/list/1")).toThrow(
      TypeError,
    );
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
