import { parseParams, type ParseParamsResult } from "./parse.js";
import type { Route } from "./route-set.js";
import { compileTemplateMatcher } from "./template/match.js";

/**
 * Matches a parsed URL's path, query and hash against a Route, shared by URL
 * and Path Matching. Returns `undefined` when there's no URL or it doesn't
 * fit the template, and otherwise the Route's validated Route Parameters or
 * each problem with them, as `parseParams` does.
 *
 * @throws TypeError naming the Route and Route Set, even without a URL, when
 * the Route's template can't be matched.
 */
export function matchRoute<R extends Route>(
  route: R,
  url: undefined | URL,
): ParseParamsResult<R> | undefined {
  const matcher = compileTemplateMatcher(route.template);
  if (!matcher.supported) {
    throw new TypeError(
      `Route ${JSON.stringify(route.name)} in Route Set ${JSON.stringify(route.routeSetName)} can't be used for URL Matching: ${matcher.reason}`,
    );
  }

  const values = url && matcher.match(url);
  return values && parseParams(route, values);
}
