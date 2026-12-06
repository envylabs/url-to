import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  createPathMatcher,
  createUrlMatcher,
  defineRouteSet,
  type Route,
  route,
} from "../src/index.js";

const ORIGIN = "https://example.com";

const routes = defineRouteSet("agreement", {
  AccountSettings: route("/account.php?action=settings&view=full{&tab}"),
  Archive: route("/archive{.parts*}"),
  Docs: route("/docs{/sections*}"),
  ExplodedShared: route("/search{/q*}{?q*}"),
  File: route("/files/{+path}"),
  Filters: route("/items{;tags*}"),
  Find: route("/find?scope=all+items{&q}"),
  Guide: route("/guide{#section}"),
  Item: route("/items/{id}"),
  ItemReview: route("/items/{itemId}/reviews/{reviewId}"),
  List: route("/list/{ids*}"),
  Matrix: route("/items{;id,mode}"),
  MixedShared: route("/search/{q}{?q*}"),
  Page: route("/a{?q}{#h}"),
  Pair: route("/{a}{b}"),
  Point: route("/map{;lat,lng}"),
  Raw: route("/files/{+path}/raw"),
  Report: route("/reports/{id}{.format}", {
    params: z.object({ format: z.string().optional(), id: z.string() }),
  }),
  Results: route("/search{?q,page}"),
  Reviews: route("/items/{id}?view=full#reviews"),
  Section: route("/section{#x,y}"),
  Segments: route("/docs{/section,page}"),
  Shared: route("/search/{q}{?q}"),
  Size: route("/size/{x,y}"),
  Steps: route("/path{#steps*}"),
  Tagged: route("/search{?q,tags*}"),
  User: route("/users/{userId}{?tab}", {
    params: z.strictObject({
      tab: z.string().optional(),
      userId: z.coerce.number().int(),
    }),
  }),
  Version: route("/v/{name}-{version}"),
});

// Widened, so one table can hold every Route.
const matchPath = createPathMatcher(routes) as (
  route: Route,
  path: string,
) => unknown;
const matchUrl = createUrlMatcher(routes, ORIGIN) as (
  route: Route,
  url: string | URL,
) => unknown;

type Case = readonly [name: RouteName, path: string];

type RouteName = {
  [Key in keyof typeof routes]: (typeof routes)[Key] extends Route
    ? Key
    : never;
}[keyof typeof routes];

const cases: Record<string, readonly Case[]> = {
  "ambiguous splits": [
    ["Version", "/v/a-b-c"],
    ["Version", "/v/a%2Db"],
    ["Version", "/v/a%2D-b"],
    ["Pair", "/ab"],
  ],
  "empty values": [
    ["Item", "/items/"],
    ["Segments", "/docs//b"],
    ["Matrix", "/items;id;mode=a"],
  ],
  "fragment variables": [
    ["Guide", "/guide#intro"],
    ["Guide", "/guide#a/b?c#d,e:f%20g%C3%A9"],
    ["Guide", "/guide#a b"],
    ["Guide", "/guide"],
    ["Guide", "/guide#"],
    ["Section", "/section#1,2"],
    ["Section", "/section#1"],
    ["Section", "/section#1,2,3"],
    ["Steps", "/path#a,b%2Cc,d/e"],
    ["Steps", "/path"],
    ["Reviews", "/items/7?view=full#reviews"],
    ["Reviews", "/items/7?view=full#"],
    ["Reviews", "/items/7?view=full#review"],
    ["Reviews", "/items/7?view=full#%72eviews"],
    ["Reviews", "/items/7?view=full"],
    ["Page", "/a?q=1#top"],
    ["Page", "/a#top?q=1"],
    ["Page", "/a?#"],
  ],
  "inputs that don't match": [
    ["Item", "/users/42"],
    ["Item", "/items/1/edit"],
    ["Item", "/items/50%"],
    ["Item", "/items/%zz"],
    ["Item", "/items/%C3"],
    ["Item", "/items/%FF"],
    ["Guide", "/guide#50%"],
    ["Results", "/search?q=%FF"],
    ["Results", "/search?q=ok&q=%C3"],
  ],
  "label variables": [
    ["Report", "/reports/7.tar.csv"],
    ["Report", "/reports/7"],
    ["Report", "/reports/7.a/b"],
    ["Archive", "/archive.tar.gz"],
    ["Archive", "/archive"],
  ],
  normalization: [
    ["Item", "/a/../items/1"],
    ["Item", "/items/./1"],
    ["Item", "/items/7/../1"],
    ["Item", "/items/%2e%2e/1"],
    ["Item", "/items\\1"],
    ["File", "/files/a\\b/../c"],
    ["Item", "/items/1\t"],
    ["Item", "/items/a b"],
  ],
  "path-style variables": [
    ["Point", "/map;lat=1.5;lng=a%3Bb"],
    ["Point", "/map;lng=2;lat=1"],
    ["Point", "/map;lng=2"],
    ["Point", "/map;lat;lng=2"],
    ["Point", "/map;lat=1;zoom=3"],
    ["Point", "/map;lat=1/2"],
    ["Matrix", "/items;id=1"],
    ["Filters", "/items;tags=a;tags;tags=c"],
  ],
  "path segment variables": [
    ["Segments", "/docs/a/b"],
    ["Segments", "/docs/a"],
    ["Segments", "/docs/a/b/c"],
    ["Docs", "/docs/a/b%2Fc/d"],
    ["Docs", "/docs"],
  ],
  "query variables": [
    ["Results", "/search?utm_source=email&page=2&q=lamp"],
    ["Results", "/search"],
    ["Results", "/search?"],
    ["Results", "/search?q=a&q=b"],
    ["Results", "/search?ref=50%&q=lamp"],
    ["AccountSettings", "/account.php?tab=email&view=full&action=settings"],
    ["AccountSettings", "/account.php?action=settings&tab=email"],
    ["AccountSettings", "/account.php?action=profile&view=full"],
    ["Find", "/find?q=red+lamp%21&scope=all%20items"],
    ["Tagged", "/search?utm_source=email&tags=new&q=red+lamp&tags=sale"],
    ["Tagged", "/search?tags=a,b"],
  ],
  "repeated variables": [
    ["Shared", "/search/lamp?q=lamp"],
    ["Shared", "/search/lamp?q=desk"],
    ["MixedShared", "/search/lamp,desk?q=lamp&q=desk"],
    ["ExplodedShared", "/search/lamp/desk?q=lamp&q=desk"],
    ["ExplodedShared", "/search/lamp?q=lamp&q=desk"],
  ],
  "reserved variables": [
    ["File", "/files/a/b/c.txt"],
    ["File", "/files/a%2Fb%20c:d"],
    ["File", "/files/a/b?c=d#e/f"],
    ["Raw", "/files/a/b/raw"],
  ],
  schemas: [
    ["User", "/users/42?tab=posts&utm_source=email"],
    ["User", "/users/abc"],
  ],
  "simple variables": [
    ["Item", "/items/42"],
    ["Item", "/items/a:b@c!d"],
    ["Item", "/items/a%20b%2Fc%C3%A9"],
    ["Item", "/items/é"],
    ["Item", "/items/42?utm_source=x#top"],
    ["ItemReview", "/items/7/reviews/9"],
    ["Size", "/size/1,2"],
    ["Size", "/size/1"],
    ["Size", "/size/1,2,3"],
    ["List", "/list/1,a%2Cb,3"],
    ["List", "/list/1"],
  ],
  "values that don't round-trip": [
    ["File", "/files/a%2Fb"],
    ["Report", "/reports/7.tar.gz"],
    ["Docs", "/docs/a=1/b=2"],
  ],
};

describe.each(Object.entries(cases))(
  "Path Matching agrees with URL Matching: %s",
  (_, table) => {
    it.each(table)("%s %j", (name, path) => {
      expect(matchPath(routes[name], path)).toEqual(
        matchUrl(routes[name], `${ORIGIN}${path}`),
      );
    });

    it.each(table)("%s %j, through a parsed URL's parts", (name, path) => {
      const url = new URL(`${ORIGIN}${path}`);

      expect(
        matchPath(routes[name], url.pathname + url.search + url.hash),
      ).toEqual(matchUrl(routes[name], url));
    });
  },
);

describe("Path Matching disagrees with URL Matching", () => {
  const hosts = defineRouteSet("hosts", {
    Edit: route("/{id}/edit"),
    Path: route("/{+path}"),
  });
  const matchHostPath = createPathMatcher(hosts);
  const matchHostUrl = createUrlMatcher(hosts, ORIGIN);

  it.each([
    [hosts.Path, "//other.example.com/x"],
    [hosts.Path, "/\\other.example.com/x"],
    [hosts.Edit, "//edit"],
  ] as const)(
    "only for a URL whose path starts with `//`, which would read as a host: %#",
    (hostRoute, path) => {
      const url = new URL(`${ORIGIN}${path}`);

      expect(url.pathname).toMatch(/^\/\//);
      expect(matchHostUrl(hostRoute, url)).toBeDefined();
      expect(
        matchHostPath(hostRoute, url.pathname + url.search + url.hash),
      ).toBeUndefined();
    },
  );
});
