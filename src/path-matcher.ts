import { type MatchableRoute, matchRoute } from "./match-route.js";
import type { ParseParamsResult } from "./parse.js";
import type { Route, RouteSet } from "./route-set.js";
import type { RouteDefinition } from "./route.js";

/**
 * Matches root-relative paths, with an optional query and fragment, against
 * the Routes of one Route Set. Returns `undefined` when the path doesn't
 * match, and otherwise the Route's validated Route Parameters or each problem
 * with them, as `parseParams` does. A Route whose template has parts out of
 * order is a compile error.
 */
export type PathMatcher<RouteSetName extends string> = <
  R extends Route<RouteDefinition, string, RouteSetName>,
>(
  route: MatchableRoute<R>,
  path: string,
) => ParseParamsResult<R> | undefined;

/** The placeholder Origin a path is parsed on, which matching never reads. */
const PLACEHOLDER_ORIGIN = "http://path.invalid";

/**
 * Creates a path matcher for a Route Set.
 *
 * @example
 * ```ts
 * const matchTrackerPath = createPathMatcher(tracker);
 *
 * matchTrackerPath(tracker.Issue, "/app/issues/42?tab=1#top");
 * // { success: true, data: { project: "app", number: 42 } }
 *
 * matchTrackerPath(tracker.Issue, "/app/issues/latest");
 * // { success: false, issues: [{ path: ["number"], message: "..." }] }
 *
 * matchTrackerPath(tracker.Issue, "/app/pulls/42");
 * // undefined
 *
 * matchTrackerPath(tracker.Issue, "https://tracker.example.com/app/issues/42");
 * // undefined: only root-relative paths can match
 * ```
 */
export function createPathMatcher<RouteSetName extends string>(
  _routeSet: RouteSet<RouteSetName>,
): PathMatcher<RouteSetName> {
  return <R extends Route<RouteDefinition, string, RouteSetName>>(
    matchable: MatchableRoute<R>,
    path: string,
  ): ParseParamsResult<R> | undefined =>
    // A Route whose check failed at compile time is still checked when matched.
    matchRoute(matchable as R, toUrl(path));
}

/**
 * Parses a root-relative path on the placeholder Origin, or `undefined` for
 * anything else, including a path the URL parser would read as naming a host:
 * it drops tabs and newlines, and reads `\` as `/`.
 */
function toUrl(path: string): undefined | URL {
  const parsed = path.replaceAll(/[\t\n\r]/g, "");
  return path.startsWith("/") && !/^\/[/\\]/.test(parsed)
    ? new URL(path, PLACEHOLDER_ORIGIN)
    : undefined;
}
