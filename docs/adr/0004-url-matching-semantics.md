# URL and Path Matching accept what real URLs contain, and resolve ambiguity instead of rejecting it

URL Matching checks a whole URL against a Route and an Origin, and it is built on the package's own template engine (ADR 0002), not `URLPattern`. It has three outcomes: the URL doesn't match (`undefined`), it fits the template but its Route Parameters are invalid, or it matches with validated Route Parameters. The last two use the same result shape as `parseParams`. Its first users read external URLs, which they don't control. So the rules aim to accept every URL a Route could reasonably describe, and to resolve each URL to exactly one set of Route Parameters:

- **The Origin must be equal** (scheme, host and port, as ADR 0003 defines them).
- **Values are lenient**: a value runs until its operator's structural boundary (`/`, `?`, `#`, and the operator's own separator), not until the first character the builder would have escaped. `/items/{id}` matches `/items/a:b`. Only `{+x}` and `{#x}` values may contain `/`.
- **Fewest undefined variables first, then leftmost-longest**: of the ways a path can match, the one that leaves the fewest variables undefined wins. Among those, each variable, from left to right, takes the longest text that still lets the rest of the URL match. `/reports/{id}{.format}` reads `/reports/7.tar.csv` as `id: "7.tar"`, `format: "csv"`. Leftmost-longest alone would give `id` all of `7.tar.csv` and leave the optional `format` undefined, so an extension would never be read; preferring fewer undefined variables gives `format` the text after the last dot, and leftmost-longest then gives `id` the rest.
- **A variable used more than once must read equal values**, in whichever parts of the URL it appears, or the URL doesn't match. Values are compared as strings or lists, so a list never equals a string with the same text.
- **Optional in the URL, required by the Route**: path segment, label and path-style variables may be missing from the URL, as in building. For a template-only Route, a missing path-type variable is then reported as invalid Route Parameters ("is required"), as in `parseParams`; a Route whose schema marks it optional gets `undefined`.
- **The query is a set of pairs**: unknown keys are ignored, and order doesn't matter. Literal query pairs in the template must be present. Values are percent-decoded and `+` is a space, as in `URLSearchParams`, but a malformed escape in a key the template reads means the URL doesn't match. Repeated keys become a list, as in `parseParams`. A schema sees only the template's variables.
- **The hash is ignored** unless the template has a fragment part.
- **Exploded variables are read as lists, never records**: a record expansion loses the variable's name, so it can't be told apart from unknown query parameters.
- **Malformed input doesn't match**: an unparseable URL, or a malformed percent-escape. An empty path value fits the template, so it is reported as invalid Route Parameters.
- **Templates with parts out of order** (path after query or fragment, or query after fragment) are rejected for matching only, at compile time and with a `TypeError` naming the Route. Building them stays allowed, since rejecting them in `route()` would be a breaking change.

Path Matching checks a path against a Route with no Origin, for an app's own middleware, service workers, or links whose Origin varies or doesn't matter. It follows every rule above except the Origin check, and it parses the path as a URL on an `http:` Origin would. So for any URL `u` whose path doesn't start with `//`, matching `u.pathname + u.search + u.hash` as a path gives the same result as matching `u` as a URL. Only root-relative strings can match: the string must start with a single `/`. An absolute URL, a protocol-relative string (`//host/x`), a relative path, or the empty string doesn't match, and neither throws. Neither does a path whose leading `/` is followed by `/` or `\` once tabs and newlines are removed, since the URL parser reads that as naming a host. A path matcher takes no `URL` objects.

## Considered Options

- **`URLPattern`**: absent from Node 22, and it has its own template language, which could drift from ours.
- **Strict values** (accept only the characters the builder writes): this would make matching the exact inverse of building, but it rejects ordinary external URLs that leave `:`, `@` or `!` unescaped.
- **Rejecting ambiguous templates**: this is hard to detect at the type level, and it would rule out `{id}{.format}`, which is common.
- **Path Matching that accepts absolute URLs or `URL` objects and ignores their Origin**: convenient for middleware, but it would quietly match a URL from any host, which is what the Origin check exists to prevent. A caller with a `URL` passes its path, query and hash.
- **Reading a path that starts with `//` as a path**: Path Matching would then agree with URL Matching for every URL, including `https://example.com//x`. But a link to `//host/x` names another host, and matching it as one of the app's paths is what the single `/` rule prevents. A URL whose path starts with `//` is rare, and a URL matcher still matches it.
- **A Next.js path matcher**: left out. `usePathname()` and `request.nextUrl.pathname` both exclude `basePath`, as the Next path-to does, so the plain path matcher already fits. One can be added later without a breaking change.
- **A throwing variant and a "which Route in this Route Set matches?" helper**: left out. Invalid Route Parameters are expected with untrusted input, and overlapping Routes need a policy of their own. Either can be added later without a breaking change.

## Consequences

Matching is not an exact inverse of building. Values come back as strings, or lists of strings, unless a schema coerces them. And some values don't survive a round trip through building and then matching:

- A reserved value containing `%2F` comes back with `/`.
- A label value containing `.` loses everything before its last dot to the preceding variable. The same goes for any value containing the text that follows its variable: `/v/{name}-{version}` builds `{ name: "a", version: "b-c" }` as `/v/a-b-c`, which reads back as `name: "a-b"`, `version: "c"`. Two variables with nothing between them give the first one everything.
- Records come back as lists.
