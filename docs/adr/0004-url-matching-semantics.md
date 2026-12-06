# URL Matching accepts what real URLs contain, and resolves ambiguity instead of rejecting it

URL Matching checks a whole URL against a Route and an Origin, and it is built on the package's own template engine (ADR 0002), not `URLPattern`. It has three outcomes: the URL doesn't match (`undefined`), it fits the template but its Route Parameters are invalid, or it matches with validated Route Parameters. The last two use the same result shape as `parseParams`. Its first users read external URLs, which they don't control. So the rules aim to accept every URL a Route could reasonably describe, and to resolve each URL to exactly one set of Route Parameters:

- **The Origin must be equal** (scheme, host and port, as ADR 0003 defines them).
- **Values are lenient**: a value runs until its operator's structural boundary (`/`, `?`, `#`, and the operator's own separator), not until the first character the builder would have escaped. `/items/{id}` matches `/items/a:b`. Only `{+x}` and `{#x}` values may contain `/`.
- **Leftmost-longest**: each variable, from left to right, takes the longest text that still lets the rest of the URL match. `/reports/{id}{.format}` reads `/reports/7.tar.csv` as `id: "7.tar"`, `format: "csv"`.
- **The query is a set of pairs**: unknown keys are ignored, and order doesn't matter. Literal query pairs in the template must be present. Values are decoded as `URLSearchParams` decodes them (`+` is a space), and repeated keys become a list, as in `parseParams`. A schema sees only the template's variables.
- **The hash is ignored** unless the template has a fragment part.
- **Exploded variables are read as lists, never records**: a record expansion loses the variable's name, so it can't be told apart from unknown query parameters.
- **Malformed input doesn't match**: an unparseable URL, or a malformed percent-escape. An empty path value fits the template, so it is reported as invalid Route Parameters.
- **Templates with parts out of order** (path after query or fragment, or query after fragment) are rejected for matching only, at compile time and with a `TypeError` naming the Route. Building them stays allowed, since rejecting them in `route()` would be a breaking change.

## Considered Options

- **`URLPattern`**: absent from Node 22, and it has its own template language, which could drift from ours.
- **Strict values** (accept only the characters the builder writes): this would make matching the exact inverse of building, but it rejects ordinary external URLs that leave `:`, `@` or `!` unescaped.
- **Rejecting ambiguous templates**: this is hard to detect at the type level, and it would rule out `{id}{.format}`, which is common.
- **A throwing variant and a "which Route in this Route Set matches?" helper**: left out. Invalid Route Parameters are expected with untrusted input, and overlapping Routes need a policy of their own. Either can be added later without a breaking change.

## Consequences

Matching is not an exact inverse of building. Some values don't survive a round trip through building and then matching: a reserved value containing `%2F` decodes to `/`, a label value containing `.` loses everything before its last dot to the preceding variable, and records come back as lists.
