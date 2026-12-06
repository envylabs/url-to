import { describe, expectTypeOf, it } from "vitest";
import { z } from "zod";

import {
  createUrlMatcher,
  defineRouteSet,
  type ParseParamsResult,
  route,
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

  it("requires an Origin", () => {
    // @ts-expect-error: the Origin is required
    createUrlMatcher(app);
  });
});
