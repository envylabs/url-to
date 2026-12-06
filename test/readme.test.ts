// Mirrors the examples in README.md, so that every result shown there is
// checked. Keep the two in step: change one, change the other.
import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  createPathMatcher,
  createPathTo,
  createUrlMatcher,
  createUrlTo,
  defineRouteSet,
  parseParams,
  parseParamsOrThrow,
  type Route,
  route,
  type RouteDefinition,
  UrlToError,
} from "../src/index.js";
import {
  createNextPathTo,
  createNextUrlTo,
  defineNextRouteSet,
} from "../src/next.js";

import "./fixtures/next-param-map.js";

function thrownBy(build: () => unknown): unknown {
  try {
    build();
  } catch (error) {
    return error;
  }
  throw new Error("expected an error to be thrown");
}

describe("README: Quick start", () => {
  const app = defineRouteSet("app", {
    Home: route("/"),
    Item: route("/items/{id}"),
    Search: route("/search{?q,page}"),
  });

  it("builds paths and URLs", () => {
    const pathTo = createPathTo(app);
    const urlTo = createUrlTo(app, "https://www.example.com");

    expect(pathTo(app.Home)).toBe("/");
    expect(pathTo(app.Item, { id: "a/b c" })).toBe("/items/a%2Fb%20c");
    expect(pathTo(app.Search, { q: "red shoes" })).toBe(
      "/search?q=red%20shoes",
    );
    expect(urlTo(app.Item, { id: "42" })).toBe(
      "https://www.example.com/items/42",
    );
  });
});

describe("README: Routes and Route Sets", () => {
  const app = defineRouteSet("app", {
    Home: route("/"),
    Order: route("/orders/{orderId}"),
  });

  it("names each Route after its key", () => {
    expect(app.Order.name).toBe("Order");
    expect(app.Order.routeSetName).toBe("app");
    expect(app.Order.template).toBe("/orders/{orderId}");
  });
});

describe("README: Templates", () => {
  const docs = defineRouteSet("docs", {
    Download: route("/files/{+path}"),
    Export: route("/reports/{id}{.format}"),
    Filter: route("/items{?filter*}"),
    Guide: route("/guide{/sections*}{#heading}"),
    Map: route("/map{;lat,lng}"),
    Search: route("/search{?q,tags*}"),
    Settings: route("/account.php?action=settings{&tab}"),
  });
  const pathTo = createPathTo(docs);

  it("expands every operator", () => {
    expect(pathTo(docs.Download, { path: "guides/getting started.pdf" })).toBe(
      "/files/guides/getting%20started.pdf",
    );
    expect(pathTo(docs.Export, { format: "csv", id: "7" })).toBe(
      "/reports/7.csv",
    );
    expect(
      pathTo(docs.Guide, { heading: "setup", sections: ["install", "next"] }),
    ).toBe("/guide/install/next#setup");
    expect(pathTo(docs.Map, { lat: 51.5, lng: -0.12 })).toBe(
      "/map;lat=51.5;lng=-0.12",
    );
    expect(pathTo(docs.Search, { q: "lamp", tags: ["new", "sale"] })).toBe(
      "/search?q=lamp&tags=new&tags=sale",
    );
    expect(pathTo(docs.Settings, { tab: "billing" })).toBe(
      "/account.php?action=settings&tab=billing",
    );
    expect(pathTo(docs.Filter, { filter: { color: "red", size: "m" } })).toBe(
      "/items?color=red&size=m",
    );
  });

  it("leaves out undefined optional values", () => {
    expect(pathTo(docs.Search)).toBe("/search");
    expect(pathTo(docs.Settings)).toBe("/account.php?action=settings");
  });

  it("follows RFC 6570 for an empty query value", () => {
    expect(pathTo(docs.Search, { q: "" })).toBe("/search?q=");
  });

  it("rejects an empty path value in a template-only Route", () => {
    expect(() => pathTo(docs.Export, { format: "csv", id: "" })).toThrow(
      UrlToError,
    );
  });

  it("rejects templates that don't start with /", () => {
    expect(() => route("items/{id}" as "/items/{id}")).toThrow(TypeError);
  });
});

describe("README: url-to and Origins", () => {
  const api = defineRouteSet("api", {
    Order: route("/orders/{orderId}"),
  });

  it("builds URLs against several Origins", () => {
    const publicUrlTo = createUrlTo(api, "https://api.example.com");
    const internalUrlTo = createUrlTo(api, "http://api.internal:8080");

    expect(publicUrlTo(api.Order, { orderId: "A-1" })).toBe(
      "https://api.example.com/orders/A-1",
    );
    expect(internalUrlTo(api.Order, { orderId: "A-1" })).toBe(
      "http://api.internal:8080/orders/A-1",
    );
  });

  it("accepts a bare trailing slash", () => {
    const urlTo = createUrlTo(api, "https://api.example.com/");

    expect(urlTo(api.Order, { orderId: "A-1" })).toBe(
      "https://api.example.com/orders/A-1",
    );
  });

  it("rejects an Origin with anything but a scheme, host and port", () => {
    expect(() => createUrlTo(api, "https://example.com/app")).toThrow(
      "Invalid Origin: must not include a path",
    );
    expect(() => createUrlTo(api, "https://example.com?ref=1")).toThrow(
      "Invalid Origin: must not include a query",
    );
    expect(() => createUrlTo(api, "https://example.com#top")).toThrow(
      "Invalid Origin: must not include a fragment",
    );
    expect(() => createUrlTo(api, "https://user:pw@example.com")).toThrow(
      "Invalid Origin: must not include credentials",
    );
    expect(() => createUrlTo(api, "example.com")).toThrow(
      "Invalid Origin: must be an absolute URL with a scheme and host",
    );
  });
});

describe("README: Route Parameter schemas", () => {
  const app = defineRouteSet("app", {
    Order: route("/orders/{orderId}", {
      params: z.object({ orderId: z.number().int().positive() }),
    }),
    Report: route("/reports/{day}", {
      params: z.object({
        day: z.date().transform((date) => date.toISOString().slice(0, 10)),
      }),
    }),
    Team: route("/teams/{slug}", {
      params: z.object({ slug: z.string().trim().toLowerCase().min(1) }),
    }),
  });
  const pathTo = createPathTo(app);

  it("fills the template from the schema's output", () => {
    expect(pathTo(app.Order, { orderId: 1001 })).toBe("/orders/1001");
    expect(pathTo(app.Report, { day: new Date("2026-03-01T12:00:00Z") })).toBe(
      "/reports/2026-03-01",
    );
    expect(pathTo(app.Team, { slug: "  Support " })).toBe("/teams/support");
  });

  it("throws a UrlToError when validation fails", () => {
    expect(() => pathTo(app.Order, { orderId: -1 })).toThrow(UrlToError);
  });

  it("rejects an output key the template doesn't use", () => {
    const loose = defineRouteSet("loose", {
      Order: route("/orders/{orderId}", {
        // @ts-expect-error: stale is not in the template, which is also caught at compile time
        params: z
          .object({ orderId: z.string() })
          .transform((value) => ({ ...value, stale: "x" })),
      }),
    });
    const error = thrownBy(() =>
      createPathTo(loose)(loose.Order, { orderId: "1" }),
    );

    expect(error).toBeInstanceOf(UrlToError);
    expect((error as UrlToError).message).toBe(
      'Invalid Route Parameters for Route "Order" in Route Set "loose": stale: is not a variable in the template',
    );
  });

  it("rejects an asynchronous schema", () => {
    const slow = defineRouteSet("slow", {
      Item: route("/items/{id}", {
        params: z.object({
          id: z.string().refine(async (id) => Promise.resolve(id !== "")),
        }),
      }),
    });

    expect(() => createPathTo(slow)(slow.Item, { id: "1" })).toThrow(TypeError);
  });
});

describe("README: meta", () => {
  const app = defineRouteSet("app", {
    Orders: route("/orders", { meta: { title: "Orders" } }),
  });

  it("keeps meta on the Route", () => {
    expect(app.Orders.meta.title).toBe("Orders");
  });
});

describe("README: Errors", () => {
  const app = defineRouteSet("app", {
    Invite: route("/invites/{token}", {
      params: z.object({ token: z.string().length(32) }),
    }),
  });
  const pathTo = createPathTo(app);

  it("names the Route and failing keys, never the values", () => {
    const error = thrownBy(() => pathTo(app.Invite, { token: "secret-value" }));

    expect(error).toBeInstanceOf(UrlToError);
    const urlToError = error as UrlToError;
    expect(urlToError.message).toBe(
      'Invalid Route Parameters for Route "Invite" in Route Set "app": token: Too small: expected string to have exactly 32 characters',
    );
    expect(urlToError.message).not.toContain("secret-value");
    expect(urlToError.route).toBe(app.Invite);
    expect(urlToError.routeSetName).toBe("app");
    expect(urlToError.issues).toEqual([
      {
        message: "Too small: expected string to have exactly 32 characters",
        path: ["token"],
      },
    ]);
  });
});

describe("README: Reverse parsing", () => {
  const app = defineRouteSet("app", {
    ItemSearch: route("/items/{id}{?q,tags*}"),
    Orders: route("/accounts/{accountId}/orders{?page}", {
      params: z.object({
        accountId: z.string().min(1),
        page: z.coerce.number().int().positive().optional(),
      }),
    }),
  });

  it("parses merged sources", () => {
    const result = parseParams(
      app.Orders,
      { accountId: "acct_1" },
      new URLSearchParams("page=2"),
    );

    expect(result).toEqual({
      data: { accountId: "acct_1", page: 2 },
      success: true,
    });
  });

  it("reports issues instead of throwing", () => {
    const result = parseParams(app.Orders, { accountId: "" });

    expect(result.success).toBe(false);
  });

  it("parses template-only Routes, with repeated keys as lists", () => {
    expect(
      parseParamsOrThrow(
        app.ItemSearch,
        { id: "7" },
        new URLSearchParams("q=lamp&tags=new&tags=sale&utm_source=email"),
      ),
    ).toEqual({ id: "7", q: "lamp", tags: ["new", "sale"] });
  });

  it("parses a Next page's params and searchParams records", () => {
    expect(
      parseParamsOrThrow(
        app.ItemSearch,
        { id: "7" },
        { q: "lamp", tags: ["new", "sale"], utm_source: undefined },
      ),
    ).toEqual({ id: "7", q: "lamp", tags: ["new", "sale"] });
  });

  it("builds an optional path segment from a schema", () => {
    const site = defineRouteSet("site", {
      Items: route("/items{/id}", {
        params: z.object({ id: z.string().min(1).optional() }),
      }),
    });
    const pathTo = createPathTo(site);

    expect(pathTo(site.Items)).toBe("/items");
    expect(pathTo(site.Items, { id: "7" })).toBe("/items/7");
  });

  it("throws a UrlToError from the throwing variant", () => {
    expect(() => parseParamsOrThrow(app.ItemSearch, {})).toThrow(UrlToError);
  });
});

describe("README: URL Matching", () => {
  const tracker = defineRouteSet("tracker", {
    Issue: route("/{project}/issues/{number}", {
      params: z.object({
        number: z.coerce.number().int().positive(),
        project: z.string(),
      }),
    }),
  });
  const matchTrackerUrl = createUrlMatcher(
    tracker,
    "https://tracker.example.com",
  );

  it("reports each of the three outcomes", () => {
    expect(
      matchTrackerUrl(
        tracker.Issue,
        "https://tracker.example.com/app/issues/42?tab=1#top",
      ),
    ).toEqual({ data: { number: 42, project: "app" }, success: true });
    expect(
      matchTrackerUrl(
        tracker.Issue,
        "https://tracker.example.com/app/issues/latest",
      ),
    ).toEqual({
      issues: [{ message: expect.any(String) as string, path: ["number"] }],
      success: false,
    });
    expect(
      matchTrackerUrl(
        tracker.Issue,
        "https://tracker.example.com/app/pulls/42",
      ),
    ).toBeUndefined();
  });

  it("reports an empty value as invalid Route Parameters", () => {
    const app = defineRouteSet("app", { Item: route("/items/{id}") });
    const matchUrl = createUrlMatcher(app, "https://example.com");

    expect(matchUrl(app.Item, "https://example.com/items/")).toEqual({
      issues: [{ message: "must not be empty", path: ["id"] }],
      success: false,
    });
    expect(
      matchUrl(app.Item, "https://example.com/items/1/edit"),
    ).toBeUndefined();
    expect(matchUrl(app.Item, "https://example.com/items/1/")).toBeUndefined();
  });

  it("follows the documented rules", () => {
    const app = defineRouteSet("app", {
      Item: route("/items/{id}"),
      Version: route("/v/{name}-{version}"),
    });
    const matchUrl = createUrlMatcher(app, "https://example.com");

    expect(matchUrl(app.Item, "https://example.com/items/a:b@c!")).toEqual({
      data: { id: "a:b@c!" },
      success: true,
    });
    expect(
      matchUrl(app.Version, "https://example.com/v/a%2Db"),
    ).toBeUndefined();
    expect(matchUrl(app.Version, "https://example.com/v/a-b-c")).toEqual({
      data: { name: "a-b", version: "c" },
      success: true,
    });
  });

  describe("Fragments", () => {
    const docs = defineRouteSet("docs", {
      Guide: route("/guide{#section}"),
      Reviews: route("/items/{id}#reviews"),
      Steps: route("/steps{#steps*}"),
    });
    const matchDocsUrl = createUrlMatcher(docs, "https://docs.example.com");

    it("reads a fragment expression from the hash", () => {
      expect(
        matchDocsUrl(
          docs.Guide,
          "https://docs.example.com/guide#setup/install",
        ),
      ).toEqual({ data: { section: "setup/install" }, success: true });
      expect(
        matchDocsUrl(docs.Guide, "https://docs.example.com/guide"),
      ).toEqual({ data: {}, success: true });
      expect(
        matchDocsUrl(docs.Steps, "https://docs.example.com/steps#a,b%2Cc"),
      ).toEqual({ data: { steps: ["a", "b,c"] }, success: true });
    });

    it("requires a literal fragment to equal the hash", () => {
      expect(
        matchDocsUrl(docs.Reviews, "https://docs.example.com/items/7#reviews"),
      ).toEqual({ data: { id: "7" }, success: true });
      expect(
        matchDocsUrl(docs.Reviews, "https://docs.example.com/items/7#details"),
      ).toBeUndefined();
    });
  });
});

describe("README: URL Matching, path operators", () => {
  const files = defineRouteSet("files", {
    Docs: route("/docs{/sections*}"),
    Map: route("/map{;lat,lng}"),
    Raw: route("/files/{+path}/raw"),
    Report: route("/reports/{id}{.format}"),
    Size: route("/size/{width,height}"),
  });
  const matchFilesUrl = createUrlMatcher(files, "https://files.example.com");

  it("matches every path operator", () => {
    expect(
      matchFilesUrl(files.Raw, "https://files.example.com/files/a/b/raw"),
    ).toEqual({ data: { path: "a/b" }, success: true });
    expect(
      matchFilesUrl(
        files.Report,
        "https://files.example.com/reports/7.tar.csv",
      ),
    ).toEqual({ data: { format: "csv", id: "7.tar" }, success: true });
    expect(
      matchFilesUrl(files.Docs, "https://files.example.com/docs/guide/setup"),
    ).toEqual({ data: { sections: ["guide", "setup"] }, success: true });
    expect(
      matchFilesUrl(files.Size, "https://files.example.com/size/640,480"),
    ).toEqual({ data: { height: "480", width: "640" }, success: true });
    expect(
      matchFilesUrl(files.Map, "https://files.example.com/map;lat=1.5;lng=2"),
    ).toEqual({ data: { lat: "1.5", lng: "2" }, success: true });
    expect(
      matchFilesUrl(files.Map, "https://files.example.com/map;lat=1.5;zoom=3"),
    ).toBeUndefined();
  });

  it("treats path segment variables as optional", () => {
    const app = defineRouteSet("app", {
      Pair: route("/x{/a}{/b}", {
        params: z.object({
          a: z.string().optional(),
          b: z.string().optional(),
        }),
      }),
    });
    const matchUrl = createUrlMatcher(app, "https://example.com");

    expect(matchUrl(app.Pair, "https://example.com/x/1")).toEqual({
      data: { a: "1" },
      success: true,
    });
  });
});

describe("README: URL Matching, values that don't round-trip", () => {
  const files = defineRouteSet("files", {
    Docs: route("/docs{/sections*}"),
    Raw: route("/files/{+path}/raw"),
    Report: route("/reports/{id}{.format}"),
  });
  const matchFilesUrl = createUrlMatcher(files, "https://files.example.com");
  const filesUrlTo = createUrlTo(files, "https://files.example.com");

  it("changes reserved escapes, label values with dots, and records", () => {
    expect(
      matchFilesUrl(files.Raw, filesUrlTo(files.Raw, { path: "a%2Fb" })),
    ).toEqual({ data: { path: "a/b" }, success: true });
    expect(
      matchFilesUrl(
        files.Report,
        filesUrlTo(files.Report, { format: "tar.gz", id: "7" }),
      ),
    ).toEqual({ data: { format: "gz", id: "7.tar" }, success: true });
    expect(
      matchFilesUrl(
        files.Docs,
        filesUrlTo(files.Docs, { sections: { lang: "en", page: "setup" } }),
      ),
    ).toEqual({ data: { sections: ["lang=en", "page=setup"] }, success: true });
  });

  it("gives the text after a variable to the variable before it", () => {
    const app = defineRouteSet("app", {
      Joined: route("/v/{name}{version}"),
      Version: route("/v/{name}-{version}"),
    });
    const urlTo = createUrlTo(app, "https://example.com");
    const matchUrl = createUrlMatcher(app, "https://example.com");

    const url = urlTo(app.Version, { name: "a", version: "b-c" });
    expect(url).toBe("https://example.com/v/a-b-c");
    expect(matchUrl(app.Version, url)).toEqual({
      data: { name: "a-b", version: "c" },
      success: true,
    });
    expect(
      matchUrl(app.Joined, urlTo(app.Joined, { name: "a", version: "b" })),
    ).toEqual({
      issues: [{ message: "must not be empty", path: ["version"] }],
      success: false,
    });
  });

  it("returns values as strings", () => {
    const app = defineRouteSet("app", { Item: route("/items/{id}") });
    const urlTo = createUrlTo(app, "https://example.com");
    const matchUrl = createUrlMatcher(app, "https://example.com");

    expect(matchUrl(app.Item, urlTo(app.Item, { id: 7 }))).toEqual({
      data: { id: "7" },
      success: true,
    });
  });
});

describe("README: URL Matching, templates with parts out of order", () => {
  const legacy = defineRouteSet("legacy", {
    Find: route("/search?q={term}"),
    Item: route("/items?view=full{/id}"),
    Search: route("/search{?q}/results"),
    Section: route("/guide#{section}"),
  });
  // Type-erased, as a JavaScript caller would pass them.
  const erased = (
    definition: Route<RouteDefinition, string, "legacy">,
  ): Route<RouteDefinition, string, "legacy"> => definition;
  const matchLegacyUrl = createUrlMatcher(legacy, "https://legacy.example.com");

  it("throws a TypeError naming the Route on first match", () => {
    expect(() =>
      matchLegacyUrl(
        erased(legacy.Search),
        "https://legacy.example.com/search/results",
      ),
    ).toThrow(
      new TypeError(
        'Route "Search" in Route Set "legacy" can\'t be used for URL Matching: its parts are out of order, with path content after a query part',
      ),
    );
    expect(() =>
      matchLegacyUrl(
        erased(legacy.Find),
        "https://legacy.example.com/search?q=lamp",
      ),
    ).toThrow(
      new TypeError(
        'Route "Find" in Route Set "legacy" can\'t be used for URL Matching: its parts are out of order, with path content after a query part',
      ),
    );
    expect(() =>
      matchLegacyUrl(erased(legacy.Item), "https://legacy.example.com/items"),
    ).toThrow(/with path content after a query part$/);
    expect(() =>
      matchLegacyUrl(
        erased(legacy.Section),
        "https://legacy.example.com/guide",
      ),
    ).toThrow(/with path content after a fragment part$/);
  });

  it("still builds them", () => {
    const pathTo = createPathTo(legacy);

    expect(pathTo(legacy.Search, { q: "lamp" })).toBe("/search?q=lamp/results");
    expect(pathTo(legacy.Item, { id: "7" })).toBe("/items?view=full/7");
    expect(pathTo(legacy.Section, { section: "setup" })).toBe("/guide#setup");
  });

  it("matches the query expression alternative", () => {
    const search = defineRouteSet("search", { Find: route("/search{?q}") });
    const pathTo = createPathTo(search);
    const matchUrl = createUrlMatcher(search, "https://legacy.example.com");

    expect(pathTo(search.Find, { q: "lamp" })).toBe("/search?q=lamp");
    expect(
      matchUrl(search.Find, "https://legacy.example.com/search?q=lamp"),
    ).toEqual({ data: { q: "lamp" }, success: true });
  });
});

describe("README: URL Matching, query matching", () => {
  const app = defineRouteSet("app", {
    Search: route("/search{?q,tags*}"),
    Settings: route("/account.php?action=settings{&tab}"),
  });
  const matchUrl = createUrlMatcher(app, "https://example.com");

  it("reads query variables by key, ignoring unknown keys", () => {
    expect(
      matchUrl(
        app.Search,
        "https://example.com/search?utm_source=email&tags=new&q=red+lamp&tags=sale",
      ),
    ).toEqual({
      data: { q: "red lamp", tags: ["new", "sale"] },
      success: true,
    });
  });

  it("requires literal query pairs, in any order", () => {
    expect(
      matchUrl(
        app.Settings,
        "https://example.com/account.php?tab=email&action=settings",
      ),
    ).toEqual({ data: { tab: "email" }, success: true });
    expect(
      matchUrl(app.Settings, "https://example.com/account.php?action=profile"),
    ).toBeUndefined();
  });
});

describe("README: Path Matching", () => {
  const tracker = defineRouteSet("tracker", {
    Issue: route("/{project}/issues/{number}", {
      params: z.object({
        number: z.coerce.number().int().positive(),
        project: z.string(),
      }),
    }),
  });
  const matchTrackerPath = createPathMatcher(tracker);

  it("has the three outcomes of URL Matching", () => {
    expect(matchTrackerPath(tracker.Issue, "/app/issues/42?tab=1#top")).toEqual(
      { data: { number: 42, project: "app" }, success: true },
    );
    expect(matchTrackerPath(tracker.Issue, "/app/issues/latest")).toEqual({
      issues: [expect.objectContaining({ path: ["number"] })],
      success: false,
    });
    expect(matchTrackerPath(tracker.Issue, "/app/pulls/42")).toBeUndefined();
  });

  it.each([
    "https://tracker.example.com/app/issues/42",
    "//other.example.com/app/issues/42",
    "app/issues/42",
    "",
  ])("matches only a root-relative path: %j", (path) => {
    expect(matchTrackerPath(tracker.Issue, path)).toBeUndefined();
  });

  it("normalizes a path as a URL's path is", () => {
    expect(matchTrackerPath(tracker.Issue, "/app/pulls/../issues/42")).toEqual({
      data: { number: 42, project: "app" },
      success: true,
    });
    expect(matchTrackerPath(tracker.Issue, "/app\\issues\\42")).toEqual({
      data: { number: 42, project: "app" },
      success: true,
    });
  });

  it("matches a URL's path, query and hash", () => {
    const url = new URL("https://preview-7.tracker.example.com/app/issues/42");

    expect(
      matchTrackerPath(tracker.Issue, url.pathname + url.search + url.hash),
    ).toEqual({ data: { number: 42, project: "app" }, success: true });
  });
});

describe("README: Next.js", () => {
  const web = defineNextRouteSet("web", {
    Docs: route("/docs{/slug*}"),
    Home: route("/"),
    Item: route("/items/{id}{?tab}"),
    Robots: route("/robots.txt", { next: false }),
    UserPost: route("/users/{userId}/posts/{postId}"),
  });

  it("builds paths without the basePath", () => {
    const pathTo = createNextPathTo(web);

    expect(pathTo(web.Item, { id: "42", tab: "reviews" })).toBe(
      "/items/42?tab=reviews",
    );
    expect(pathTo(web.Docs, { slug: ["guides", "setup"] })).toBe(
      "/docs/guides/setup",
    );
    expect(pathTo(web.Robots)).toBe("/robots.txt");
  });

  it("builds URLs with the basePath", () => {
    const urlTo = createNextUrlTo(web, "https://www.example.com", {
      basePath: "/app",
    });

    expect(urlTo(web.Item, { id: "42" })).toBe(
      "https://www.example.com/app/items/42",
    );
    expect(urlTo(web.Home)).toBe("https://www.example.com/app");
  });

  it("matches paths without the basePath", () => {
    const matchWebPath = createPathMatcher(web);

    expect(matchWebPath(web.Item, "/items/42")).toEqual({
      data: { id: "42" },
      success: true,
    });
    expect(matchWebPath(web.Item, "/app/items/42")).toBeUndefined();
  });
});

describe("README: Adopting @envylabs/url-to in an existing app", () => {
  const app = defineRouteSet("app", {
    Item: route("/items/{id}"),
    ItemSearch: route("/items{?q,page}", {
      params: z.object({
        page: z.coerce.number().int().positive().optional(),
        q: z.string().optional(),
      }),
    }),
    User: route("/users/{userId}"),
  });
  const pathTo = createPathTo(app);
  const urlTo = createUrlTo(app, "https://www.example.com");

  it("replaces a hand-built path, query string and URL", () => {
    const id = "42";
    const q = "lamp";
    const page = 2;
    const userId = "7";

    expect(pathTo(app.Item, { id })).toBe("/items/42");
    expect(pathTo(app.ItemSearch, { page, q })).toBe("/items?q=lamp&page=2");
    expect(urlTo(app.User, { userId })).toBe("https://www.example.com/users/7");
  });

  it("builds a Route from another Route Set with the same name", () => {
    const users = defineRouteSet("app", {
      Profile: route("/users/{userId}/profile"),
    });

    expect(pathTo(users.Profile, { userId: "7" })).toBe("/users/7/profile");
  });

  it("rejects an Origin with a path, so the prefix goes in the templates", () => {
    const app = defineRouteSet("app", {
      Item: route("/app/items/{id}"),
    });
    const error = thrownBy(() =>
      createUrlTo(app, "https://www.example.com/app"),
    );

    expect(error).toBeInstanceOf(TypeError);
    expect(error).toHaveProperty(
      "message",
      "Invalid Origin: must not include a path",
    );

    const urlTo = createUrlTo(app, "https://www.example.com");

    expect(urlTo(app.Item, { id: "42" })).toBe(
      "https://www.example.com/app/items/42",
    );
  });

  it("replaces hand-written parsing", () => {
    const searchParams = new URLSearchParams("q=lamp&page=2");

    expect(parseParams(app.ItemSearch, searchParams)).toEqual({
      data: { page: 2, q: "lamp" },
      success: true,
    });
    expect(parseParamsOrThrow(app.Item, { id: "42" })).toEqual({ id: "42" });
  });

  it("gives an external system its own Route Set and Origin", () => {
    const support = defineRouteSet("support", {
      Article: route("/articles/{articleId}"),
    });
    const supportUrlTo = createUrlTo(support, "https://support.example.com");

    expect(supportUrlTo(support.Article, { articleId: "123" })).toBe(
      "https://support.example.com/articles/123",
    );
  });

  describe("Adopting in a Next.js app", () => {
    const app = defineNextRouteSet("app", {
      Item: route("/items/{id}"),
      ItemSearch: route("/items{?q,page}", {
        params: z.object({
          page: z.coerce.number().int().positive().optional(),
          q: z.string().optional(),
        }),
      }),
      Robots: route("/robots.txt", { next: false }),
      User: route("/users/{userId}"),
    });
    const pathTo = createNextPathTo(app);

    it("builds the same paths from a Next Route Set", () => {
      expect(pathTo(app.Item, { id: "42" })).toBe("/items/42");
      expect(pathTo(app.ItemSearch, { page: 2, q: "lamp" })).toBe(
        "/items?q=lamp&page=2",
      );
      expect(pathTo(app.Robots)).toBe("/robots.txt");
    });

    it("passes the basePath to the Next url-to, not the Origin", () => {
      const error = thrownBy(() =>
        createNextUrlTo(app, "https://www.example.com/app"),
      );

      expect(error).toBeInstanceOf(TypeError);
      expect(error).toHaveProperty(
        "message",
        "Invalid Origin: must not include a path",
      );

      const urlTo = createNextUrlTo(app, "https://www.example.com", {
        basePath: "/app",
      });

      expect(urlTo(app.User, { userId: "7" })).toBe(
        "https://www.example.com/app/users/7",
      );
      expect(pathTo(app.User, { userId: "7" })).toBe("/users/7");
    });
  });
});
