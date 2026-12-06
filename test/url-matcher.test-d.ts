import { describe, expectTypeOf, it } from "vitest";
import { z } from "zod";

import {
  createUrlMatcher,
  defineRouteSet,
  type ParseParamsResult,
  type Route,
  route,
  type RouteDefinition,
  type UrlMatcher,
} from "../src/index.js";

import { admin, app } from "./fixtures/route-sets.js";

const users = defineRouteSet("users", {
  User: route("/users/{userId}", {
    params: z.object({ userId: z.coerce.number() }),
  }),
});

describe("createUrlMatcher types", () => {
  it("returns a UrlMatcher for the Route Set", () => {
    expectTypeOf(createUrlMatcher(app, "https://example.com")).toEqualTypeOf<
      UrlMatcher<"app">
    >();
  });

  it("returns a ParseParamsResult or undefined", () => {
    const matchUrl = createUrlMatcher(app, "https://example.com");

    expectTypeOf(
      matchUrl(app.Item, "https://example.com/items/1"),
    ).toEqualTypeOf<ParseParamsResult<typeof app.Item> | undefined>();
  });

  it("types data with the schema's output", () => {
    const matchUrl = createUrlMatcher(users, "https://example.com");
    const result = matchUrl(users.User, new URL("https://example.com/users/1"));

    if (result?.success) {
      expectTypeOf(result.data).toEqualTypeOf<{ userId: number }>();
    }
  });

  it("types data with a template-only Route's parsed Route Parameters", () => {
    const matchUrl = createUrlMatcher(app, "https://example.com");
    const result = matchUrl(
      app.ItemReview,
      "https://example.com/items/1/reviews/2",
    );

    if (result?.success) {
      expectTypeOf(result.data).toEqualTypeOf<{
        itemId: string;
        reviewId: string;
      }>();
    }
  });

  it("takes a string or URL", () => {
    const matchUrl = createUrlMatcher(app, "https://example.com");

    // @ts-expect-error: the URL is required
    matchUrl(app.Item);
    // @ts-expect-error: a URL is a string or URL
    matchUrl(app.Item, { href: "https://example.com/items/1" });
  });

  it("rejects a Route from another Route Set", () => {
    const matchUrl = createUrlMatcher(app, "https://example.com");

    // @ts-expect-error: admin.Dashboard belongs to the "admin" Route Set
    matchUrl(admin.Dashboard, "https://example.com/dashboard");
    // @ts-expect-error: an unnamed RouteDefinition isn't a Route
    matchUrl(route("/"), "https://example.com/");
  });

  it("rejects a Route whose template has parts out of order", () => {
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
    const matchUrl = createUrlMatcher(unordered, "https://example.com");
    const url = "https://example.com/items";

    // @ts-expect-error: path content after a fragment part
    matchUrl(unordered.FragmentExpressionThenPathExpression, url);
    // @ts-expect-error: path content after a fragment part
    matchUrl(unordered.FragmentExpressionThenPathLiteral, url);
    // @ts-expect-error: query content after a fragment part
    matchUrl(unordered.FragmentExpressionThenQueryExpression, url);
    // @ts-expect-error: query content after a fragment part
    matchUrl(unordered.FragmentExpressionThenQueryLiteral, url);
    // @ts-expect-error: path content after a fragment part
    matchUrl(unordered.FragmentLiteralThenPathExpression, url);
    // @ts-expect-error: query content after a fragment part
    matchUrl(unordered.FragmentLiteralThenQueryExpression, url);
    // @ts-expect-error: path content after a query part
    matchUrl(unordered.QueryExpressionThenPathExpression, url);
    // @ts-expect-error: path content after a query part
    matchUrl(unordered.QueryExpressionThenPathLiteral, url);
    // @ts-expect-error: path content after a query part
    matchUrl(unordered.QueryLiteralThenPathExpression, url);
    // @ts-expect-error: path content after a query part
    matchUrl(unordered.QueryLiteralThenSimpleExpression, url);
  });

  it("accepts a Route whose template has parts in order", () => {
    const ordered = defineRouteSet("ordered", {
      FragmentText: route("/items#top?view=list/more"),
      QueryText: route("/items?view=list/more{&page}&sort=name{#top}"),
      Repeated: route("/items{?view}{?page}{#top}{#bottom}"),
    });
    const matchUrl = createUrlMatcher(ordered, "https://example.com");
    const url = "https://example.com/items";

    expectTypeOf(matchUrl(ordered.FragmentText, url)).toEqualTypeOf<
      ParseParamsResult<typeof ordered.FragmentText> | undefined
    >();
    expectTypeOf(matchUrl(ordered.QueryText, url)).toEqualTypeOf<
      ParseParamsResult<typeof ordered.QueryText> | undefined
    >();
    expectTypeOf(matchUrl(ordered.Repeated, url)).toEqualTypeOf<
      ParseParamsResult<typeof ordered.Repeated> | undefined
    >();
  });

  it("accepts a type-erased Route, leaving the check to runtime", () => {
    const matchUrl = createUrlMatcher(app, "https://example.com");
    const erased: Route<RouteDefinition, string, "app"> = app.Item;

    matchUrl(erased, "https://example.com/items/1");
  });

  it("requires an Origin", () => {
    // @ts-expect-error: the Origin is required
    createUrlMatcher(app);
  });
});
