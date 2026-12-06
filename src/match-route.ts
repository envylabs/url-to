import { parseParams, type ParseParamsResult } from "./parse.js";
import type { Route } from "./route-set.js";
import { compileTemplateMatcher } from "./template/match.js";
import type { CheckPartOrder, PartOrderError } from "./template/types.js";

/**
 * `R`, or the `PartOrderError` its template's parts out of order raise. A
 * conditional type rather than an intersection, so that `R` is inferred from
 * the Route alone.
 */
export type MatchableRoute<R extends Route> =
  CheckPartOrder<R["template"]> extends PartOrderError
    ? CheckPartOrder<R["template"]>
    : R;

/**
 * Matches a parsed URL's path, query and hash against a Route. Returns
 * `undefined` when there's no URL or it doesn't fit the template, and
 * otherwise the Route's validated Route Parameters or each problem with them,
 * as `parseParams` does.
 *
 * @throws TypeError naming the Route, its Route Set and the kind of matching,
 * even without a URL, when the Route's template can't be matched.
 */
export function matchRoute<R extends Route>(
  matchable: MatchableRoute<R>,
  url: undefined | URL,
  matching: "Path Matching" | "URL Matching",
): ParseParamsResult<R> | undefined {
  // A Route whose check failed at compile time is still checked when matched.
  const route = matchable as R;
  const matcher = compileTemplateMatcher(route.template);
  if (!matcher.supported) {
    throw new TypeError(
      `Route ${JSON.stringify(route.name)} in Route Set ${JSON.stringify(route.routeSetName)} can't be used for ${matching}: ${matcher.reason}`,
    );
  }

  const values = url && matcher.match(url);
  return values && parseParams(route, values);
}
