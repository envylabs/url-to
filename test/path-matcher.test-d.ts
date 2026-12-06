import { describe, expectTypeOf, it } from "vitest";
import { z } from "zod";

import {
  createPathMatcher,
  defineRouteSet,
  type ParseParamsResult,
  type PathMatcher,
  type Route,
  route,
  type RouteDefinition,
} from "../src/index.js";

import { admin, app } from "./fixtures/route-sets.js";

const users = defineRouteSet("users", {
  User: route("/users/{userId}", {
    params: z.object({ userId: z.coerce.number() }),
  }),
});

describe("createPathMatcher types", () => {
  it("returns a PathMatcher for the Route Set", () => {
    expectTypeOf(createPathMatcher(app)).toEqualTypeOf<PathMatcher<"app">>();
  });

  it("returns a ParseParamsResult or undefined", () => {
    const matchPath = createPathMatcher(app);

    expectTypeOf(matchPath(app.Item, "/items/1")).toEqualTypeOf<
      ParseParamsResult<typeof app.Item> | undefined
    >();
  });

  it("types data with the schema's output", () => {
    const matchPath = createPathMatcher(users);
    const result = matchPath(users.User, "/users/1");

    if (result?.success) {
      expectTypeOf(result.data).toEqualTypeOf<{ userId: number }>();
    }
  });

  it("types data with a template-only Route's parsed Route Parameters", () => {
    const matchPath = createPathMatcher(app);
    const result = matchPath(app.ItemReview, "/items/1/reviews/2");

    if (result?.success) {
      expectTypeOf(result.data).toEqualTypeOf<{
        itemId: string;
        reviewId: string;
      }>();
    }
  });

  it("takes only a string", () => {
    const matchPath = createPathMatcher(app);

    // @ts-expect-error: the path is required
    matchPath(app.Item);
    // @ts-expect-error: a URL object is rejected, so its Origin isn't ignored
    matchPath(app.Item, new URL("https://example.com/items/1"));
  });

  it("rejects a Route from another Route Set", () => {
    const matchPath = createPathMatcher(app);

    // @ts-expect-error: admin.Dashboard belongs to the "admin" Route Set
    matchPath(admin.Dashboard, "/dashboard");
    // @ts-expect-error: an unnamed RouteDefinition isn't a Route
    matchPath(route("/"), "/");
  });

  it("rejects a Route whose template has parts out of order", () => {
    const unordered = defineRouteSet("unordered", {
      FragmentExpressionThenPathLiteral: route("/items{#top}/more"),
      QueryExpressionThenPathLiteral: route("/items{?view}/more"),
      QueryLiteralThenSimpleExpression: route("/items?view={view}"),
    });
    const matchPath = createPathMatcher(unordered);

    // @ts-expect-error: path content after a fragment part
    matchPath(unordered.FragmentExpressionThenPathLiteral, "/items");
    // @ts-expect-error: path content after a query part
    matchPath(unordered.QueryExpressionThenPathLiteral, "/items");
    // @ts-expect-error: path content after a query part
    matchPath(unordered.QueryLiteralThenSimpleExpression, "/items");
  });

  it("accepts a Route whose template has parts in order", () => {
    const ordered = defineRouteSet("ordered", {
      Repeated: route("/items{?view}{?page}{#top}{#bottom}"),
    });
    const matchPath = createPathMatcher(ordered);

    expectTypeOf(matchPath(ordered.Repeated, "/items")).toEqualTypeOf<
      ParseParamsResult<typeof ordered.Repeated> | undefined
    >();
  });

  it("accepts a type-erased Route, leaving the check to runtime", () => {
    const matchPath = createPathMatcher(app);
    const erased: Route<RouteDefinition, string, "app"> = app.Item;

    matchPath(erased, "/items/1");
  });

  it("takes only a Route Set", () => {
    // @ts-expect-error: the Route Set is required
    createPathMatcher();
  });
});
