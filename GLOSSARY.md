# url-to

Typed, validated construction of known paths and URLs, for an application's own pages and for the external systems it links to.

## Language

**Route**:
A named, known destination: a URI template plus an optional schema for the values that fill it. It may be a page, an API endpoint, or a file, local or external.
_Avoid_: Page, Destination, Endpoint, Path definition

**Route Definition**:
A Route before it belongs to a Route Set: its template, optional schema, and data, with no name yet. Placing it in a Route Set names it and makes it a Route of that Route Set.
_Avoid_: Unnamed route, Route spec, Route config

**Route Parameters**:
The values that fill a Route's template, covering both path segments and query values.
_Avoid_: Path parameters, Template arguments, Args

**Route Set**:
A named collection of Routes that are served together. It carries no Origin, so it can be served from more than one.
_Avoid_: Pages, Route table, Site

**Origin**:
The scheme, host, and port a Route Set is served from, e.g. `https://www.example.com`.
_Avoid_: Base URL, Domain, Host, Site URL

**URL Matching**:
Checking a whole URL against a Route and an Origin. The URL either matches, yielding the Route's validated Route Parameters; fits the Route's template but carries invalid Route Parameters; or doesn't match at all. Distinct from reverse parsing, which validates Route Parameters already extracted by something else.
_Avoid_: Recognition, URL parsing, Reverse routing

**Path Matching**:
Checking a path, with its optional query and fragment but no Origin, against a Route. It has the same three outcomes as URL Matching. URL Matching is Path Matching plus an equal Origin.
_Avoid_: Route recognition, Path parsing

**Next route pattern**:
A Next.js file-system route, written with bracketed segments, e.g. `/items/[itemId]`. It is distinct from a Route, which may be bound to one.
_Avoid_: Next route (unqualified), Page route
