// Mirrors the compile-time behavior shown in README.md. Keep the two in step:
// change one, change the other. The runtime results are in readme.test.ts.
import type { Route as NextRoute } from "next";
import { describe, expectTypeOf, it } from "vitest";
import { z } from "zod";

import {
  createPathMatcher,
  createPathTo,
  createUrlMatcher,
  createUrlTo,
  defineRouteSet,
  parseParams,
  route,
  type RouteParameters,
} from "../src/index.js";
import {
  createNextPathTo,
  createNextUrlTo,
  defineNextRouteSet,
} from "../src/next.js";

import "./fixtures/next-param-map.js";

describe("README: Routes and Route Sets", () => {
  it("requires exactly the Route Parameters a Route takes", () => {
    const app = defineRouteSet("app", {
      Home: route("/"),
      Item: route("/items/{id}"),
      Search: route("/search{?q,page}"),
    });
    const pathTo = createPathTo(app);

    expectTypeOf<RouteParameters<typeof app.Item>>().toEqualTypeOf<{
      id: boolean | number | string;
    }>();
    expectTypeOf(pathTo(app.Search)).toEqualTypeOf<string>();
    // @ts-expect-error: id is required
    pathTo(app.Item);
    // @ts-expect-error: the Route has no Route Parameters
    pathTo(app.Home, {});
    // @ts-expect-error: itemId isn't a variable in the template
    pathTo(app.Item, { itemId: "1" });
  });

  it("rejects a Route from another Route Set", () => {
    const app = defineRouteSet("app", { Home: route("/") });
    const admin = defineRouteSet("admin", { Home: route("/") });
    const urlTo = createUrlTo(app, "https://www.example.com");

    // @ts-expect-error: admin.Home belongs to the "admin" Route Set
    urlTo(admin.Home);
  });
});

describe("README: Templates", () => {
  it("rejects unsupported templates", () => {
    // @ts-expect-error: templates must start with /
    route("items/{id}");
    // @ts-expect-error: prefix modifiers are not supported
    route("/items/{id:3}");
  });

  it("accepts lists and records only in exploded expressions", () => {
    const docs = defineRouteSet("docs", {
      Guide: route("/guide{/sections*}"),
      Search: route("/search{?q}"),
    });
    const pathTo = createPathTo(docs);

    pathTo(docs.Guide, { sections: ["install", "next"] });
    // @ts-expect-error: {?q} isn't exploded, so it takes a single value
    pathTo(docs.Search, { q: ["lamp", "desk"] });
  });

  it("rejects an optional value in a simple or reserved expression", () => {
    route("/orders/{orderId}", {
      // @ts-expect-error: a missing orderId would build "/orders/"
      params: z.object({ orderId: z.string().optional() }),
    });
    route("/search{?q}", {
      params: z.object({ q: z.string().optional() }),
    });
  });

  it("allows an optional path segment with a schema", () => {
    const app = defineRouteSet("app", {
      Items: route("/items{/id}", {
        params: z.object({ id: z.string().min(1).optional() }),
      }),
    });

    createPathTo(app)(app.Items);
  });
});

describe("README: Route Parameter schemas", () => {
  const app = defineRouteSet("app", {
    Report: route("/reports/{day}", {
      params: z.object({
        day: z.date().transform((date) => date.toISOString().slice(0, 10)),
      }),
    }),
  });

  it("takes the schema's input type", () => {
    const pathTo = createPathTo(app);

    pathTo(app.Report, { day: new Date() });
    // @ts-expect-error: day takes a Date, the schema's input
    pathTo(app.Report, { day: "2026-03-01" });
  });

  it("parses to the schema's output type", () => {
    const result = parseParams(app.Report, { day: new Date() });

    if (result.success) {
      expectTypeOf(result.data).toEqualTypeOf<{ day: string }>();
    }
  });

  it("parses a Next page's awaited params and searchParams", () => {
    const params: { id: string } = { id: "7" };
    const searchParams: Record<string, string | string[] | undefined> = {};
    const routes = defineRouteSet("routes", {
      ItemSearch: route("/items/{id}{?q,tags*}"),
    });

    expectTypeOf(
      parseParams(routes.ItemSearch, params, searchParams),
    ).toHaveProperty("success");
  });

  it("rejects a schema whose keys don't match the template", () => {
    route("/items/{itemId}", {
      // @ts-expect-error: the template's variable is itemId
      params: z.object({ itemID: z.string() }),
    });
  });
});

describe("README: meta", () => {
  it("keeps meta's literal type", () => {
    const app = defineRouteSet("app", {
      Orders: route("/orders", { meta: { title: "Orders" } }),
    });

    expectTypeOf(app.Orders.meta).toEqualTypeOf<{
      readonly title: "Orders";
    }>();
  });
});

describe("README: URL Matching", () => {
  it("types data with the schema's output, or undefined when it doesn't match", () => {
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
    const result = matchTrackerUrl(
      tracker.Issue,
      "https://tracker.example.com/app/issues/42",
    );

    expectTypeOf(result).toExtend<object | undefined>();
    if (result === undefined) {
      expectTypeOf(result).toEqualTypeOf<undefined>();
    } else if (result.success) {
      expectTypeOf(result.data).toEqualTypeOf<{
        number: number;
        project: string;
      }>();
    }
  });
});

describe("README: URL Matching, templates with parts out of order", () => {
  it("rejects them at compile time", () => {
    const legacy = defineRouteSet("legacy", {
      Find: route("/search?q={term}"),
      Item: route("/items?view=full{/id}"),
      Search: route("/search{?q}/results"),
      Section: route("/guide#{section}"),
    });
    const matchLegacyUrl = createUrlMatcher(
      legacy,
      "https://legacy.example.com",
    );

    // @ts-expect-error: path content after a query part
    matchLegacyUrl(legacy.Search, "https://legacy.example.com/search/results");
    // @ts-expect-error: path content after a query part
    matchLegacyUrl(legacy.Find, "https://legacy.example.com/search?q=lamp");
    // @ts-expect-error: path content after a query part
    matchLegacyUrl(legacy.Item, "https://legacy.example.com/items");
    // @ts-expect-error: path content after a fragment part
    matchLegacyUrl(legacy.Section, "https://legacy.example.com/guide");
  });
});

describe("README: URL Matching, query matching", () => {
  it("types query variables as optional strings, or lists for exploded ones", () => {
    const app = defineRouteSet("app", {
      Search: route("/search{?q,tags*}"),
    });
    const matchUrl = createUrlMatcher(app, "https://example.com");
    const result = matchUrl(
      app.Search,
      "https://example.com/search?utm_source=email&tags=new&q=red+lamp&tags=sale",
    );

    if (result?.success) {
      expectTypeOf(result.data.q).toEqualTypeOf<string | undefined>();
      expectTypeOf(result.data.tags).toEqualTypeOf<
        string | string[] | undefined
      >();
    }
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

  it("types data with the schema's output, or undefined when it doesn't match", () => {
    const result = matchTrackerPath(tracker.Issue, "/app/issues/42?tab=1#top");

    expectTypeOf(result).toExtend<object | undefined>();
    if (result === undefined) {
      expectTypeOf(result).toEqualTypeOf<undefined>();
    } else if (result.success) {
      expectTypeOf(result.data).toEqualTypeOf<{
        number: number;
        project: string;
      }>();
    }
  });

  it("takes only strings", () => {
    const url = new URL("https://preview-7.tracker.example.com/app/issues/42");

    // @ts-expect-error: a URL's Origin can't be ignored by accident
    matchTrackerPath(tracker.Issue, url);
    matchTrackerPath(tracker.Issue, url.pathname + url.search + url.hash);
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

  it("types checked Routes as Next's Route", () => {
    const pathTo = createNextPathTo(web);

    expectTypeOf(pathTo(web.Item, { id: "42" })).toEqualTypeOf<NextRoute>();
    expectTypeOf(pathTo(web.Robots)).toEqualTypeOf<string>();
  });

  it("returns a string from the Next url-to", () => {
    const urlTo = createNextUrlTo(web, "https://www.example.com", {
      basePath: "/app",
    });

    expectTypeOf(urlTo(web.Item, { id: "42" })).toEqualTypeOf<string>();
  });

  it("rejects templates that don't match a Next route pattern", () => {
    defineNextRouteSet("web", {
      // @ts-expect-error: /item/[id] isn't a Next route pattern
      Item: route("/item/{id}"),
    });
    defineNextRouteSet("web", {
      // @ts-expect-error: the Next route pattern is /items/[id]
      Item: route("/items/{itemId}"),
    });
  });
});

describe("README: Adopting @envylabs/url-to in an existing app", () => {
  it("treats two Route Sets with the same name as interchangeable", () => {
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
    const users = defineRouteSet("app", {
      Profile: route("/users/{userId}/profile"),
    });
    const pathTo = createPathTo(app);

    expectTypeOf(
      pathTo(users.Profile, { userId: "7" }),
    ).toEqualTypeOf<string>();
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

    it("types checked Routes as Next's Route and next: false Routes as string", () => {
      expectTypeOf(pathTo(app.Item, { id: "42" })).toEqualTypeOf<NextRoute>();
      expectTypeOf(
        pathTo(app.ItemSearch, { page: 2, q: "lamp" }),
      ).toEqualTypeOf<NextRoute>();
      expectTypeOf(pathTo(app.Robots)).toEqualTypeOf<string>();
    });

    it("accepts path-to results and plain-string links where Next's Route is expected", () => {
      expectTypeOf(pathTo(app.Item, { id: "42" })).toExtend<NextRoute>();
      expectTypeOf<"/users/7">().toExtend<NextRoute>();
    });
  });
});
