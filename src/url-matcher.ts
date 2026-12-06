import { parseOrigin } from "./origin.js";
import { parseParams, type ParseParamsResult } from "./parse.js";
import type { Route, RouteSet } from "./route-set.js";
import type { RouteDefinition } from "./route.js";
import { compileTemplateMatcher } from "./template/match.js";

/**
 * Matches URLs against the Routes of one Route Set, on one Origin. Returns
 * `undefined` when the URL doesn't match, and otherwise the Route's validated
 * Route Parameters or each problem with them, as `parseParams` does.
 */
export type UrlMatcher<RouteSetName extends string> = <
  R extends Route<RouteDefinition, string, RouteSetName>,
>(
  route: R,
  url: string | URL,
) => ParseParamsResult<R> | undefined;

/**
 * Creates a URL matcher for a Route Set and an Origin.
 *
 * @example
 * ```ts
 * const matchTrackerUrl = createUrlMatcher(
 *   tracker,
 *   "https://tracker.example.com",
 * );
 *
 * matchTrackerUrl(
 *   tracker.Issue,
 *   "https://tracker.example.com/app/issues/42?tab=1#top",
 * );
 * // { success: true, data: { project: "app", number: 42 } }
 *
 * matchTrackerUrl(tracker.Issue, "https://tracker.example.com/app/issues/latest");
 * // { success: false, issues: [{ path: ["number"], message: "..." }] }
 *
 * matchTrackerUrl(tracker.Issue, "https://tracker.example.com/app/pulls/42");
 * // undefined
 * ```
 *
 * @throws TypeError when the Origin is invalid.
 */
export function createUrlMatcher<RouteSetName extends string>(
  _routeSet: RouteSet<RouteSetName>,
  origin: string,
): UrlMatcher<RouteSetName> {
  const serializedOrigin = parseOrigin(origin);

  return (route, input) => {
    const matcher = compileTemplateMatcher(route.template);
    if (!matcher.supported) {
      throw new TypeError(
        `Route ${JSON.stringify(route.name)} in Route Set ${JSON.stringify(route.routeSetName)} can't be used for URL Matching: ${matcher.reason}`,
      );
    }

    const url = toUrl(input);
    if (url?.origin !== serializedOrigin) {
      return undefined;
    }

    const values = matcher.match(url);
    return values && parseParams(route, values);
  };
}

/** Parses an absolute URL, or `undefined` for anything else. */
function toUrl(input: string | URL): URL | undefined {
  if (input instanceof URL) {
    return input;
  }
  try {
    return new URL(input);
  } catch {
    return undefined;
  }
}
