# @envylabs/url-to

Typed, validated construction of known paths and URLs, for an application's own pages and for the external systems it links to.

Declare each **Route** once, as an [RFC 6570](https://www.rfc-editor.org/rfc/rfc6570) URI template plus an optional [Standard Schema](https://standardschema.dev) for its **Route Parameters**. Group Routes into a **Route Set**, then build paths and URLs from it:

- Route Parameter types are inferred from the template, so a missing or misspelled value is a compile error.
- Values are validated at runtime and URI-escaped by the template engine.
- Call sites pass Routes as values, not string names, so your editor's rename and Find All References work across every link.
- Error messages name the Route and the failing keys, and never include values.
- A Next.js integration checks every template against your app's real route patterns and returns Next's typed `Route`.

The package is ESM-only, tree-shakable, and has no runtime dependencies.

## Contents

- [Installation](#installation)
- [Quick start](#quick-start)
- [Routes and Route Sets](#routes-and-route-sets)
- [Templates](#templates)
- [Building paths: path-to](#building-paths-path-to)
- [Building URLs: url-to and Origins](#building-urls-url-to-and-origins)
- [Route Parameter schemas](#route-parameter-schemas)
- [meta](#meta)
- [Errors](#errors)
- [Reverse parsing](#reverse-parsing)
- [URL Matching](#url-matching)
- [Path Matching](#path-matching)
- [Next.js](#nextjs)
- [Adopting @envylabs/url-to in an existing app](#adopting-envylabsurl-to-in-an-existing-app)
- [API summary](#api-summary)

## Installation

```sh
npm install @envylabs/url-to
```

Requirements:

- Node.js 22 or later (or any runtime with the standard `URL` and `URLSearchParams`).
- ESM. The package has no CommonJS build.
- TypeScript 5.5 or later, for the type-level checks.
- For the Next.js integration only: `next` 15.5 or later. It is an optional peer dependency, so non-Next projects never install or load it.

## Quick start

```ts
import {
  createPathTo,
  createUrlTo,
  defineRouteSet,
  route,
} from "@envylabs/url-to";

export const app = defineRouteSet("app", {
  Home: route("/"),
  Item: route("/items/{id}"),
  Search: route("/search{?q,page}"),
});

const pathTo = createPathTo(app);
const urlTo = createUrlTo(app, "https://www.example.com");

pathTo(app.Home); // "/"
pathTo(app.Item, { id: "a/b c" }); // "/items/a%2Fb%20c"
pathTo(app.Search, { q: "red shoes" }); // "/search?q=red%20shoes"
urlTo(app.Item, { id: "42" }); // "https://www.example.com/items/42"
```

## Routes and Route Sets

A **Route** is a named, known place your code links to: a page, an API endpoint, or a file, in your app or in an external system. Declare it with `route(template, options?)`:

```ts
route("/orders/{orderId}");
```

A **Route Set** is a named collection of Routes that are served together, such as your app, an admin console, or a third-party service. Declare it with `defineRouteSet(name, routes)`:

```ts
import { defineRouteSet, route } from "@envylabs/url-to";

export const app = defineRouteSet("app", {
  Home: route("/"),
  Order: route("/orders/{orderId}"),
});

app.Order.name; // "Order"
app.Order.routeSetName; // "app"
app.Order.template; // "/orders/{orderId}"
```

Each key becomes the Route's name, and every Route is branded with its Route Set. The Route Set's name must be a string literal, and should be unique within your application: it is what tells Route Sets apart at compile time, and it appears in error messages.

Because a Route is a value, typing `app.` lists every Route, renaming a key with your editor updates every call site, and Find All References shows everywhere that links to it. To move a page, change only its template.

Helpers built for one Route Set reject Routes from another, so you can never build an admin path against your app's Origin:

```ts
const admin = defineRouteSet("admin", { Home: route("/") });
const urlTo = createUrlTo(app, "https://www.example.com");

urlTo(admin.Home); // compile error: admin.Home belongs to the "admin" Route Set
```

A Route with only a template infers its Route Parameters from the template. `/items/{id}` alone requires an `id`, which can be a string, number, or boolean. Add a [schema](#route-parameter-schemas) when you need more than "a value is present".

## Templates

Templates use [RFC 6570](https://www.rfc-editor.org/rfc/rfc6570) level 4 syntax. Every operator and the explode modifier (`*`) are supported:

| Operator         | Example template                     | Route Parameters                                      | Result                                     |
| ---------------- | ------------------------------------ | ----------------------------------------------------- | ------------------------------------------ |
| Simple           | `/items/{id}`                        | `{ id: "a/b c" }`                                     | `/items/a%2Fb%20c`                         |
| Reserved `+`     | `/files/{+path}`                     | `{ path: "guides/getting started.pdf" }`              | `/files/guides/getting%20started.pdf`      |
| Label `.`        | `/reports/{id}{.format}`             | `{ id: "7", format: "csv" }`                          | `/reports/7.csv`                           |
| Path segment `/` | `/guide{/sections*}`                 | `{ sections: ["install", "next"] }`                   | `/guide/install/next`                      |
| Path-style `;`   | `/map{;lat,lng}`                     | `{ lat: 51.5, lng: -0.12 }`                           | `/map;lat=51.5;lng=-0.12`                  |
| Query `?`        | `/search{?q,tags*}`                  | `{ q: "lamp", tags: ["new", "sale"] }`                | `/search?q=lamp&tags=new&tags=sale`        |
| Continuation `&` | `/account.php?action=settings{&tab}` | `{ tab: "billing" }`                                  | `/account.php?action=settings&tab=billing` |
| Fragment `#`     | `/guide{/sections*}{#heading}`       | `{ sections: ["install", "next"], heading: "setup" }` | `/guide/install/next#setup`                |

Rules:

- **Templates start with `/`.** Every Route is rooted, so `route("items/{id}")` is a compile error and throws a `TypeError` at runtime.
- **No prefix modifiers.** `{id:3}` is rejected, because truncating a value after it has been validated would build a URL nobody checked.
- **Literal query strings and fragments are allowed**, mixed with expressions, so legacy and third-party URLs can be modelled exactly: `/account.php?action=settings{&tab}`.
- **Values** are strings, numbers, booleans, and, for exploded variables only, arrays and records. Passing an array or record to an expression that isn't exploded is a compile error:

  ```ts
  const docs = defineRouteSet("docs", {
    Filter: route("/items{?filter*}"),
    Search: route("/search{?q}"),
  });
  const pathTo = createPathTo(docs);

  pathTo(docs.Filter, { filter: { color: "red", size: "m" } }); // "/items?color=red&size=m"
  pathTo(docs.Search, { q: ["lamp", "desk"] }); // compile error: {?q} takes a single value
  ```

- **Every value is escaped** by its operator's rules. Reserved (`+`) and fragment (`#`) expressions keep reserved characters such as `/`; every other operator escapes them.

### Missing and empty values

- **Undefined optional values are left out cleanly** from query, continuation, path-segment, path-style, label, and fragment expressions, with no stray separators: `pathTo(docs.Search)` is `"/search"`, and `/account.php?action=settings{&tab}` with no `tab` is `"/account.php?action=settings"`.
- **A value in a simple or reserved expression can never be missing.** Leaving out `id` in `/items/{id}` would build `/items/`, which is almost always a bug, so an optional Route Parameter in a simple (`{id}`) or reserved (`{+path}`) expression is a compile error. This is deliberate. To model an optional path segment, use a path-segment expression with a schema that makes the value optional: `/items{/id}` with `id` optional builds `/items` or `/items/7`.
- **An empty string in a query value follows RFC 6570**: `pathTo(docs.Search, { q: "" })` is `"/search?q="`.
- **Template-only Routes reject empty path values at runtime.** Without a schema, variables in simple, reserved, label, path-segment, and path-style expressions are required and must not be empty strings, empty lists or records, or lists or records with an empty member. With a schema, emptiness is the schema's call.

## Building paths: path-to

`createPathTo(routeSet)` returns a path-to: a function that builds an escaped, validated, origin-less path for any Route in that Route Set. Use it for same-origin links.

```ts
const pathTo = createPathTo(app);

pathTo(app.Home); // a Route with no Route Parameters takes no second argument
pathTo(app.Item, { id: "42" }); // required Route Parameters require the argument
pathTo(app.Search); // every Route Parameter optional: the argument is optional
```

Passing Route Parameters to a Route that has none, leaving out a required one, or passing a key the template doesn't use is a compile error.

## Building URLs: url-to and Origins

`createUrlTo(routeSet, origin)` returns a url-to with the same call shape as a path-to. It builds a fully-qualified URL, returned as a plain `string`, ready for `href`, `fetch`, redirects, and emails.

An **Origin** is the scheme, host, and optional port a Route Set is served from. A Route Set carries no Origin, so one Route Set can be served from several:

```ts
const api = defineRouteSet("api", {
  Order: route("/orders/{orderId}"),
});

const publicUrlTo = createUrlTo(api, "https://api.example.com");
const internalUrlTo = createUrlTo(api, "http://api.internal:8080");

publicUrlTo(api.Order, { orderId: "A-1" }); // "https://api.example.com/orders/A-1"
internalUrlTo(api.Order, { orderId: "A-1" }); // "http://api.internal:8080/orders/A-1"
```

The Origin is validated when the url-to is created, and an invalid one throws a `TypeError`. It must be an absolute URL with a scheme and host, and may have a port and a bare trailing `/`. Anything else is rejected, so a misconfigured Origin can't silently drop a path prefix:

```ts
createUrlTo(api, "https://example.com/app"); // TypeError: Invalid Origin: must not include a path
createUrlTo(api, "https://example.com?ref=1"); // TypeError: Invalid Origin: must not include a query
createUrlTo(api, "https://example.com#top"); // TypeError: Invalid Origin: must not include a fragment
createUrlTo(api, "https://user:pw@example.com"); // TypeError: Invalid Origin: must not include credentials
createUrlTo(api, "example.com"); // TypeError: Invalid Origin: must be an absolute URL with a scheme and host
```

The Origin is a static string. Read it from configuration once, at startup, and create one url-to per Origin.

## Route Parameter schemas

Attach any [Standard Schema](https://standardschema.dev) (Zod, Valibot, ArkType, and others) as `params` to enforce rules beyond "a value is present": non-empty strings, enums, formats, coercion, and transforms.

```ts
import { z } from "zod";

export const app = defineRouteSet("app", {
  Order: route("/orders/{orderId}", {
    params: z.object({ orderId: z.number().int().positive() }),
  }),
  Report: route("/reports/{day}", {
    params: z.object({
      day: z.date().transform((date) => date.toISOString().slice(0, 10)),
    }),
  }),
  Team: route("/teams/{slug}", {
    params: z.object({ slug: z.string().trim().toLowerCase().min(1) }),
  }),
});

const pathTo = createPathTo(app);

pathTo(app.Order, { orderId: 1001 }); // "/orders/1001"
pathTo(app.Report, { day: new Date("2026-03-01T12:00:00Z") }); // "/reports/2026-03-01"
pathTo(app.Team, { slug: "  Support " }); // "/teams/support"
pathTo(app.Order, { orderId: -1 }); // throws UrlToError
```

**Input vs output types.** The schema runs on every build:

- The argument is typed as the schema's **input** type, so you can pass values the schema coerces or transforms. `app.Report` takes `{ day: Date }`; passing a string is a compile error.
- The template is filled from the schema's **output**, so trimming, coercion, and formatting are reflected in the URL.
- The [reverse parser](#reverse-parsing) returns the schema's output type (`{ day: string }` for `app.Report`).

**The schema must match the template.** Its output keys must be exactly the template's variables, and this is checked at compile time:

```ts
route("/items/{itemId}", {
  params: z.object({ itemID: z.string() }), // compile error: the template's variable is itemId
});

route("/orders/{orderId}", {
  params: z.object({ orderId: z.string().optional() }), // compile error: a missing orderId would build "/orders/"
});
```

As a runtime safety net, an output key that isn't a template variable (for example, one a transform adds) throws a `UrlToError`, so keys left behind after moving a Route are caught.

**Schemas must validate synchronously.** Route Parameters are validated synchronously, both when building paths and URLs and when parsing, so a schema whose validation returns a Promise (for example, one with an async refinement) throws a `TypeError` naming the Route when it is used.

## meta

Attach arbitrary data to a Route with `meta`. It is kept with its literal type, so you can build app-specific features such as page titles, breadcrumbs, or analytics names on top of your Routes:

```ts
const app = defineRouteSet("app", {
  Orders: route("/orders", { meta: { title: "Orders" } }),
});

app.Orders.meta.title; // "Orders", typed as the literal "Orders"
```

## Errors

When Route Parameters fail validation, path-tos, url-tos, and `parseParamsOrThrow` throw a `UrlToError`. It exposes:

- `route`: the Route that failed.
- `routeSetName`: the name of its Route Set.
- `issues`: each failing Route Parameter, as `{ path, message }`, where `path` is the key path, such as `["token"]`.

Its message names the Route, the Route Set, and each failing key with its issue message. **Messages never include Route Parameter values**, so emails, tokens, and other sensitive data don't leak into logs or error trackers:

```ts
import { UrlToError } from "@envylabs/url-to";

const app = defineRouteSet("app", {
  Invite: route("/invites/{token}", {
    params: z.object({ token: z.string().length(32) }),
  }),
});

try {
  createPathTo(app)(app.Invite, { token: "secret-value" });
} catch (error) {
  if (error instanceof UrlToError) {
    error.message;
    // 'Invalid Route Parameters for Route "Invite" in Route Set "app": token: Too small: expected string to have exactly 32 characters'
    error.issues;
    // [{ path: ["token"], message: "Too small: expected string to have exactly 32 characters" }]
  }
}
```

The issue messages come from your schema (or, for template-only Routes, from this package). If your schema's own messages include the input value, those messages will too.

Configuration mistakes throw a `TypeError` instead: an invalid template, an invalid Origin or `basePath`, an asynchronous schema, or a Route whose template has [parts out of order](#templates-with-parts-out-of-order) passed to a URL or path matcher.

## Reverse parsing

The same Route that builds a link can validate the incoming request. `parseParams(route, ...sources)` validates incoming route params and search params, and returns a result instead of throwing:

```ts
import { parseParams, parseParamsOrThrow } from "@envylabs/url-to";

export const app = defineRouteSet("app", {
  ItemSearch: route("/items/{id}{?q,tags*}"),
  Orders: route("/accounts/{accountId}/orders{?page}", {
    params: z.object({
      accountId: z.string().min(1),
      page: z.coerce.number().int().positive().optional(),
    }),
  }),
});

const result = parseParams(
  app.Orders,
  { accountId: "acct_1" },
  new URLSearchParams("page=2"),
);
// { success: true, data: { accountId: "acct_1", page: 2 } }

if (!result.success) {
  result.issues; // [{ path, message }, ...]
}
```

- **Sources** are plain records or `URLSearchParams`, merged left to right. A key repeated in `URLSearchParams` becomes an array.
- **With a schema**, the merged values are passed to it, and `data` has the schema's output type. Unknown keys are the schema's call.
- **Template-only Routes** are validated against their inferred Route Parameters: path-type variables must be present and non-empty (as must every member of a list), and keys that aren't template variables (such as tracking parameters) are ignored. Values are strings, or lists of strings for variables that are exploded everywhere they appear.

`parseParamsOrThrow` returns the data directly and throws a `UrlToError` when the input is invalid, for when invalid input is a programming error:

```ts
parseParamsOrThrow(
  app.ItemSearch,
  { id: "7" },
  new URLSearchParams("q=lamp&tags=new&tags=sale&utm_source=email"),
);
// { id: "7", q: "lamp", tags: ["new", "sale"] }
```

In a Next.js App Router page, pass the awaited `params` and `searchParams` records as they are: `parseParams(app.ItemSearch, await params, await searchParams)`. Undefined values are ignored.

## URL Matching

Apps without a router can match URLs against the same Routes they build links from. `createUrlMatcher(routeSet, origin)` creates a URL matcher, called with a Route and a URL (a `string` or a `URL`):

```ts
import { createUrlMatcher } from "@envylabs/url-to";

export const tracker = defineRouteSet("tracker", {
  Issue: route("/{project}/issues/{number}", {
    params: z.object({
      number: z.coerce.number().int().positive(),
      project: z.string(),
    }),
  }),
});

const matchTrackerUrl = createUrlMatcher(
  tracker,
  "https://tracker.example.com",
);

matchTrackerUrl(
  tracker.Issue,
  "https://tracker.example.com/app/issues/42?tab=1#top",
);
// { success: true, data: { project: "app", number: 42 } }

matchTrackerUrl(tracker.Issue, "https://tracker.example.com/app/issues/latest");
// { success: false, issues: [{ path: ["number"], message: "..." }] }

matchTrackerUrl(tracker.Issue, "https://tracker.example.com/app/pulls/42");
// undefined
```

Each call has one of three outcomes:

- **Doesn't match**: `undefined`. The URL is on another Origin (scheme, host or port), it doesn't fit the template, it has a malformed percent-escape in a part the template reads, or it is a relative or unparseable string. Nothing is thrown.
- **Matches, with invalid Route Parameters**: `{ success: false, issues }`, as `parseParams` returns it. For example, `/items/` fits `/items/{id}`, but `id` is empty.
- **Matches**: `{ success: true, data }`, as `parseParams` returns it. A schema sees only the template's variables, so tracking parameters never reach it.

URL Matching reads external URLs, which your app doesn't control. So it accepts every URL a Route could reasonably describe, and resolves each one to exactly one set of Route Parameters, rather than rejecting templates that are ambiguous. The rules:

- **The Origin must be equal**: scheme, host and port, as for `createUrlTo`.
- **The path must fit the template exactly.** A simple variable never spans `/`, and there is no trailing-slash tolerance: `/items/{id}` doesn't match `/items/1/edit` or `/items/1/`.
- **Values are lenient**: a value runs until its operator's boundary, such as a `/` for a simple variable, not until the first character the builder would have escaped. So raw characters such as `:`, `@` and `!` are accepted. Values are percent-decoded as UTF-8.
- **Literals are compared in encoded form**, so `/v/{name}-{version}` doesn't match `/v/a%2Db`.
- **Ambiguous paths are resolved, never rejected.** The match that leaves the fewest variables undefined wins. Among those, each variable, from left to right, takes the longest text that still lets the rest match (leftmost-longest). `/v/{name}-{version}` reads `/v/a-b-c` as `name: "a-b"`, `version: "c"`.
- **A variable used more than once must read equal values**, or the URL doesn't match: `/search/{q}{?q}` matches `/search/lamp?q=lamp`, but not `/search/lamp?q=desk`.
- **Exploded variables are read as lists, never records.** A record's expansion loses the variable's name (`{?filter*}` builds `?color=red`), so it can't be told apart from unknown query parameters.
- **The query is ignored** unless the template has a query part (see [Query matching](#query-matching)), and so is the hash unless the template has a fragment part (see [Fragments](#fragments)).
- **A template's parts must be in order**: path, then query, then fragment (see [Templates with parts out of order](#templates-with-parts-out-of-order)).

### Path operators

Every path operator matches, so file paths of any depth, optional segments, extensions and matrix parameters match the Routes that build them:

```ts
export const files = defineRouteSet("files", {
  Docs: route("/docs{/sections*}"),
  Map: route("/map{;lat,lng}"),
  Raw: route("/files/{+path}/raw"),
  Report: route("/reports/{id}{.format}"),
  Size: route("/size/{width,height}"),
});

const matchFilesUrl = createUrlMatcher(files, "https://files.example.com");

matchFilesUrl(files.Raw, "https://files.example.com/files/a/b/raw");
// { success: true, data: { path: "a/b" } }

matchFilesUrl(files.Report, "https://files.example.com/reports/7.tar.csv");
// { success: true, data: { id: "7.tar", format: "csv" } }

matchFilesUrl(files.Docs, "https://files.example.com/docs/guide/setup");
// { success: true, data: { sections: ["guide", "setup"] } }

matchFilesUrl(files.Size, "https://files.example.com/size/640,480");
// { success: true, data: { width: "640", height: "480" } }

matchFilesUrl(files.Map, "https://files.example.com/map;lat=1.5;lng=2");
// { success: true, data: { lat: "1.5", lng: "2" } }

matchFilesUrl(files.Map, "https://files.example.com/map;lat=1.5;zoom=3");
// undefined
```

- **Several variables in a simple expression**, as in `{x,y}`, are split on `,` and filled left to right.
- **A reserved variable (`{+x}`) may span `/`**, but never `?` or `#`.
- **Path segment (`{/x}`), label (`{.x}`) and path-style (`{;x}`) variables are optional in the URL**, as in building. `/x{/a}{/b}` reads `/x/1` as `a: "1"`, with `b` undefined. A template-only Route requires every path-type variable, so that URL is reported as invalid Route Parameters (`b` "is required"), as `parseParams` reports it. A Route whose schema marks `b` optional matches, with `b` undefined. An empty path-type value is reported as invalid the same way.
- **Optional expressions take text when they can**, because the match with the fewest undefined variables wins. That is why `/reports/{id}{.format}` reads `7.tar.csv` with a `format`, and leftmost-longest is why `id` keeps `7.tar`.
- **A label value never contains `.`**, so a preceding variable keeps everything up to the last dot.
- **Path-style entries match in template order**. A bare `;name` reads as `""`, and an entry the template doesn't name means the URL doesn't match.
- **Exploded variables are split** on `,` for `{x*}` and `{+x*}`, on `/` for `{/x*}` and on `.` for `{.x*}`, or read from repeated entries for `{;x*}`.

### Query matching

The query is read as a set of key/value pairs, so parameters can come in any order, and unknown ones, such as tracking parameters, are ignored:

```ts
export const app = defineRouteSet("app", {
  Search: route("/search{?q,tags*}"),
  Settings: route("/account.php?action=settings{&tab}"),
});

const matchUrl = createUrlMatcher(app, "https://example.com");

matchUrl(
  app.Search,
  "https://example.com/search?utm_source=email&tags=new&q=red+lamp&tags=sale",
);
// { success: true, data: { q: "red lamp", tags: ["new", "sale"] } }

matchUrl(
  app.Settings,
  "https://example.com/account.php?tab=email&action=settings",
);
// { success: true, data: { tab: "email" } }

matchUrl(app.Settings, "https://example.com/account.php?action=profile");
// undefined
```

- **Query and continuation variables are read by key**. A missing key leaves the variable undefined.
- **Literal query pairs are required**: every pair in the template, such as `action=settings`, must be in the URL, in any order.
- **Values are percent-decoded, and `+` is a space**, as in `URLSearchParams`. Literal query pairs are decoded the same way.
- **Exploded variables are read from repeated keys**: `{?tags*}` reads `tags=new&tags=sale` as `["new", "sale"]`. A repeated key for a variable that isn't exploded is reported as invalid Route Parameters, as in `parseParams`.
- **A malformed percent-escape**, such as `?q=%ZZ` or `?q=%FF`, in a key the template reads means the URL doesn't match, though `URLSearchParams` would accept it. Unknown pairs are never checked.

### Fragments

A template's fragment part, a `{#x}` expression or literal text after `#`, is matched against the URL's hash:

```ts
const docs = defineRouteSet("docs", {
  Guide: route("/guide{#section}"),
  Reviews: route("/items/{id}#reviews"),
  Steps: route("/steps{#steps*}"),
});

const matchDocsUrl = createUrlMatcher(docs, "https://docs.example.com");

matchDocsUrl(docs.Guide, "https://docs.example.com/guide#setup/install");
// { success: true, data: { section: "setup/install" } }

matchDocsUrl(docs.Guide, "https://docs.example.com/guide");
// { success: true, data: {} }

matchDocsUrl(docs.Steps, "https://docs.example.com/steps#a,b%2Cc");
// { success: true, data: { steps: ["a", "b,c"] } }

matchDocsUrl(docs.Reviews, "https://docs.example.com/items/7#reviews");
// { success: true, data: { id: "7" } }

matchDocsUrl(docs.Reviews, "https://docs.example.com/items/7#details");
// undefined
```

- **A `{#x}` expression reads the hash**, percent-decoded. Reserved characters, including `/` and `?`, are allowed. A missing or empty hash leaves the variable undefined.
- **An exploded `{#x*}` is read as a list**, split on `,`. With several variables, as in `{#x,y}`, values are split on `,` and filled left to right.
- **A literal fragment must equal the hash**, compared in encoded form. A URL with any other hash, or none, doesn't match.

### Values that don't round-trip

Matching is not an exact inverse of building. Values come back as strings, or lists of strings, unless a schema coerces them. And some values come back changed:

```ts
const filesUrlTo = createUrlTo(files, "https://files.example.com");

matchFilesUrl(files.Raw, filesUrlTo(files.Raw, { path: "a%2Fb" }));
// { success: true, data: { path: "a/b" } }

matchFilesUrl(
  files.Report,
  filesUrlTo(files.Report, { id: "7", format: "tar.gz" }),
);
// { success: true, data: { id: "7.tar", format: "gz" } }

matchFilesUrl(
  files.Docs,
  filesUrlTo(files.Docs, { sections: { lang: "en", page: "setup" } }),
);
// { success: true, data: { sections: ["lang=en", "page=setup"] } }
```

- **A reserved value containing `%2F` comes back with `/`.** A `{+x}` expansion keeps percent-escapes as they are, and matching decodes them.
- **A label value containing `.` loses everything before its last dot** to the preceding variable, by leftmost-longest. The same goes for any value containing the text that follows its variable: `/v/{name}-{version}` builds `{ name: "a", version: "b-c" }` as `/v/a-b-c`, which reads back as `name: "a-b"`, `version: "c"`. Two variables with nothing between them, as in `/v/{name}{version}`, give the first one everything.
- **Records come back as lists**, since exploded variables are never read as records.

### Templates with parts out of order

A URL has its path, then its query, then its fragment. A template can be written with its parts in another order: path content (a literal or a path-type expression) after a query or fragment part, or query content after a fragment part. Such a Route still builds paths and URLs, but URL and Path Matching reject it. Passing it to a URL or path matcher is a compile error, and the first match against it throws a `TypeError` naming the Route:

```ts
const legacy = defineRouteSet("legacy", {
  Find: route("/search?q={term}"),
  Item: route("/items?view=full{/id}"),
  Search: route("/search{?q}/results"),
  Section: route("/guide#{section}"),
});

const matchLegacyUrl = createUrlMatcher(legacy, "https://legacy.example.com");

matchLegacyUrl(legacy.Search, "https://legacy.example.com/search/results"); // compile error: path content after a query part
// TypeError: Route "Search" in Route Set "legacy" can't be used for URL Matching: its parts are out of order, with path content after a query part

matchLegacyUrl(legacy.Find, "https://legacy.example.com/search?q=lamp"); // compile error: path content after a query part
// TypeError: Route "Find" in Route Set "legacy" can't be used for URL Matching: its parts are out of order, with path content after a query part
```

In `/search?q={term}`, `/items?view=full{/id}` and `/guide#{section}`, the expression is path-type, so it is path content even though it follows `?` or `#`. Write a query variable with a query expression instead: `/search{?q}` builds `/search?q=lamp` and matches it.

## Path Matching

Middleware, service workers and links often have only a path, or run on several Origins (preview deploys, `localhost`). `createPathMatcher(routeSet)` creates a path matcher, called with a Route and a path:

```ts
import { createPathMatcher } from "@envylabs/url-to";

const matchTrackerPath = createPathMatcher(tracker);

matchTrackerPath(tracker.Issue, "/app/issues/42?tab=1#top");
// { success: true, data: { project: "app", number: 42 } }

matchTrackerPath(tracker.Issue, "/app/issues/latest");
// { success: false, issues: [{ path: ["number"], message: "..." }] }

matchTrackerPath(tracker.Issue, "/app/pulls/42");
// undefined

matchTrackerPath(tracker.Issue, "https://tracker.example.com/app/issues/42");
// undefined: only root-relative paths can match
```

It has the same three outcomes as a URL matcher, and follows every [URL Matching rule](#url-matching) except the Origin check. A path may carry a query and a fragment, as path-to builds them.

Only a root-relative path can match: a string starting with a single `/`. An absolute URL, a protocol-relative string such as `//other.example.com/x`, a relative path such as `items/1`, and the empty string don't match, and nothing is thrown. Neither does a path whose leading `/` is followed by another `/` or a `\` once tabs and newlines are removed, since a URL parser reads that as naming a host. So a URL from another host is never mistaken for one of your paths. A path is normalized as a URL's path is: `.` and `..` segments are resolved, and `\` is read as `/`.

A path matcher takes only strings, so a `URL` can't have its Origin ignored by accident. To match a `URL` on any Origin, pass its path, query and hash:

```ts
const url = new URL("https://preview-7.tracker.example.com/app/issues/42");

matchTrackerPath(tracker.Issue, url.pathname + url.search + url.hash);
// { success: true, data: { project: "app", number: 42 } }
```

Path Matching agrees with URL Matching: for any URL `u` whose path doesn't start with `//`, matching `u.pathname + u.search + u.hash` as a path gives the same result as matching `u` with a URL matcher on `u`'s Origin.

## Next.js

The `@envylabs/url-to/next` entry point binds a Route Set to your app's Next.js route patterns. It supports the App Router and the Pages Router on Next.js 15.5 and later, and the core entry point never imports Next.

Once set up:

- Every template in a Next Route Set is checked against a known **Next route pattern** (a file-system route such as `/items/[id]`), including the segment names. Moving or deleting a page without updating its Route fails the build.
- The Next path-to returns Next's `Route` type, so its result is accepted by `Link`'s `href`, `router.push`, `redirect`, and `Form`'s `action` when `typedRoutes` is on.

### 1. Register your app's `ParamMap`

Next generates a `ParamMap` type, listing every route pattern in your app, into `.next/types/routes.d.ts`. Register it once, in a **`.ts` file** (for example `url-to.ts` at your project root) that your `tsconfig.json` includes:

```ts
// url-to.ts
import type { ParamMap } from "./.next/types/routes";

declare module "@envylabs/url-to/next" {
  interface Register {
    paramMap: ParamMap;
  }
}
```

Use a `.ts` file, not a `.d.ts` file. With `skipLibCheck` on (the Next default), a `.d.ts` file whose import can't be resolved silently turns `ParamMap` into `any`. In a `.ts` file, a missing `.next/types/routes` is a compile error you can see.

### 2. Generate the route types before type-checking

`.next/types/routes.d.ts` is written by `next dev`, `next build`, and `next typegen`. On a fresh checkout it doesn't exist yet, so the registration's import fails. In CI (and in any script that type-checks before building), run `next typegen` first:

```sh
npx next typegen
npx tsc --noEmit
```

On Next.js 16, `next dev` writes its types to `.next/dev/types` instead, so on a checkout that has only run `next dev`, run `next typegen` too. Always import from `.next/types/routes`.

`ParamMap` is generated whether or not `typedRoutes` is enabled.

### 3. Define a Next Route Set

`defineNextRouteSet` works like `defineRouteSet`, and also checks each Route against the registered `ParamMap`:

```ts
import { route } from "@envylabs/url-to";
import { defineNextRouteSet } from "@envylabs/url-to/next";

export const web = defineNextRouteSet("web", {
  Docs: route("/docs{/slug*}"), // app/docs/[...slug]/page.tsx
  Home: route("/"), // app/page.tsx
  Item: route("/items/{id}{?tab}"), // app/items/[id]/page.tsx
  Robots: route("/robots.txt", { next: false }), // not a Next route pattern
  UserPost: route("/users/{userId}/posts/{postId}"), // app/users/[userId]/posts/[postId]/page.tsx
});
```

The Next route pattern is derived from the template:

| Template                         | Next route pattern  |
| -------------------------------- | ------------------- |
| `/items/{id}`                    | `/items/[id]`       |
| `/items{/id}`                    | `/items/[id]`       |
| `/docs{/slug*}`                  | `/docs/[...slug]`   |
| `/help{/slug*}`, `slug` optional | `/help/[[...slug]]` |
| `/items/{id}{?tab}#reviews`      | `/items/[id]`       |

- `{x}` maps to `[x]`, and the variable name must equal Next's segment name.
- An exploded path-segment expression `{/x*}` maps to a catch-all `[...x]`, or to an optional catch-all `[[...x]]` when `x` is optional (in its schema).
- A path-segment expression `{/x}` that isn't exploded maps to `/[x]` when `x` is required. Next has no optional single segment, so an optional `{/x}` is a compile error in a Next Route Set: declare the Route with `next: false`, or use `{/x*}` for an optional catch-all.
- Literal text is kept. Everything from the first query or fragment (literal, or a `{?…}`, `{&…}`, or `{#…}` expression) is ignored, so search params don't affect matching.

A template that matches no pattern, or matches one with different segment names, is a compile error on that Route:

```ts
defineNextRouteSet("web", {
  Item: route("/item/{id}"), // compile error: "/item/[id]" is not a known Next route pattern
});

defineNextRouteSet("web", {
  Item: route("/items/{itemId}"), // compile error: segment names differ from "/items/[id]"
});
```

**Opting out.** Routes that aren't Next route patterns, such as `/robots.txt`, paths handled by middleware, or Pages Router API routes (`pages/api/*`, which aren't in `ParamMap`), can live in the same Route Set with `next: false`. They aren't checked, and their path is typed as a plain `string`, not Next's `Route`.

### 4. Build paths with `createNextPathTo`

```ts
import { createNextPathTo } from "@envylabs/url-to/next";

export const pathTo = createNextPathTo(web);

pathTo(web.Item, { id: "42", tab: "reviews" }); // "/items/42?tab=reviews", typed as Next's Route
pathTo(web.Docs, { slug: ["guides", "setup"] }); // "/docs/guides/setup"
pathTo(web.Robots); // "/robots.txt", typed as string
```

```tsx
import Link from "next/link";

<Link href={pathTo(web.Item, { id: "42" })}>Item 42</Link>;
```

**`typedRoutes`.** With [`typedRoutes`](https://nextjs.org/docs/app/api-reference/config/typescript#statically-typed-links) enabled in `next.config`, the path-to's result is typed as Next's `Route`, which `Link`, `router.push`, `redirect`, and `Form` accept. Without `typedRoutes`, Next's `Route` is effectively `string`, and the template checks still apply, so you get drift detection with untyped links too.

**`basePath`.** The Next path-to leaves your app's `basePath` out, because `Link`, the router, `Form`, and `redirect` add it themselves. Including it would prefix it twice.

**Path Matching.** There's no Next-specific path matcher: use [`createPathMatcher`](#path-matching) with your Next Route Set. It expects paths without the `basePath`, which is what `usePathname()` and `request.nextUrl.pathname` give.

### 5. Build URLs with `createNextUrlTo`

Fully-qualified URLs, for emails, redirects to other hosts, and server-to-server calls, need the `basePath`. Pass it to `createNextUrlTo`:

```ts
import { createNextUrlTo } from "@envylabs/url-to/next";

const urlTo = createNextUrlTo(web, "https://www.example.com", {
  basePath: "/app",
});

urlTo(web.Item, { id: "42" }); // "https://www.example.com/app/items/42"
urlTo(web.Home); // "https://www.example.com/app"
```

The Origin follows the [same rules](#building-urls-url-to-and-origins) as `createUrlTo`. The `basePath` must match your `next.config`: empty or left out for none, otherwise starting with `/`, not ending with `/`, with no query or fragment, with only characters valid unescaped in a URL path (percent-encode anything else), and with no empty, `.`, or `..` segments. As in Next, the root Route under a `basePath` is the `basePath` itself, with no trailing slash. The url-to returns a plain `string`.

### Next.js version notes

- On Next.js 15.5.0, the generated types don't accept App Router route handlers (`app/**/route.ts`) as a `Link` `href`, and `redirect` takes a plain `string`. Later 15.5 releases and Next.js 16 type both.
- `typedRoutes` types `next/link`, `next/navigation`, and `next/form`. It doesn't type the Pages Router's `next/router` methods.

## Adopting @envylabs/url-to in an existing app

These steps take an existing TypeScript app from hand-built path and URL strings to Routes. They work with any router.

### 1. Find the hand-built links

Look for the places your app builds a path or URL itself:

- Template literals and string concatenation that build a path, such as `` `/items/${id}` `` or `"/users/" + userId`.
- `new URL(path, base)`, which joins a path to a base URL read from configuration.
- Query strings built with `URLSearchParams`, or by joining `?`, `&`, and `=` by hand.

Each distinct place one of these builds is a candidate Route.

### 2. Declare a Route Set

Declare a Route for each place you're converting, group them in a Route Set, and export it from a single module that call sites import:

```ts
import {
  createPathTo,
  createUrlTo,
  defineRouteSet,
  route,
} from "@envylabs/url-to";
import { z } from "zod";

export const app = defineRouteSet("app", {
  Item: route("/items/{id}"),
  ItemSearch: route("/items{?q,page}", {
    params: z.object({
      q: z.string().optional(),
      page: z.coerce.number().int().positive().optional(),
    }),
  }),
  User: route("/users/{userId}"),
});

export const pathTo = createPathTo(app);
export const urlTo = createUrlTo(app, "https://www.example.com");
```

Use one Route Set per group of Routes served together: one for your app, and one for each external system it links to.

### 3. Replace hand-built strings

Replace each hand-built string with a path-to call, for links within your app, or a url-to call, for fully-qualified URLs in emails, redirects to other hosts, and server-to-server calls:

```ts
const id = "42";
const q = "lamp";
const page = 2;
const userId = "7";

pathTo(app.Item, { id }); // was: `/items/${id}`
pathTo(app.ItemSearch, { q, page }); // was: `/items?${new URLSearchParams({ q, page: String(page) })}`
urlTo(app.User, { userId }); // was: new URL(`/users/${userId}`, baseUrl).href
```

These return `"/items/42"`, `"/items?q=lamp&page=2"`, and `"https://www.example.com/users/7"`.

**Adopting in stages.** You don't have to convert every link at once. Converting a few Routes at a time is the normal path: path-tos and url-tos return plain strings, so their results work alongside the hand-built strings that remain. Two things to watch for as you go:

- **Grow one Route Set.** Add Routes to your app's Route Set as you convert them, rather than starting a Route Set per feature. If you do split Route Sets, give each a unique name. Names are checked only at compile time, so two Route Sets with the same name are interchangeable to the compiler:

  ```ts
  const users = defineRouteSet("app", {
    Profile: route("/users/{userId}/profile"),
  });

  pathTo(users.Profile, { userId: "7" }); // compiles and returns "/users/7/profile", though app has no Profile Route
  ```

- **An Origin can't include a path.** An existing base-URL setting that includes a path, such as `https://www.example.com/app`, is rejected as an Origin. If your app is served under a path prefix, put the prefix in the templates and use the bare Origin (see [Building URLs: url-to and Origins](#building-urls-url-to-and-origins)). In Next.js, pass the `basePath` to `createNextUrlTo` instead (see [Adopting in a Next.js app](#adopting-in-a-nextjs-app)):

  ```ts
  const app = defineRouteSet("app", {
    Item: route("/app/items/{id}"),
  });

  createUrlTo(app, "https://www.example.com/app"); // TypeError: Invalid Origin: must not include a path

  const urlTo = createUrlTo(app, "https://www.example.com");

  urlTo(app.Item, { id: "42" }); // "https://www.example.com/app/items/42"
  ```

### 4. Replace hand-written parsing

Where your app reads route params and search params by hand, validate them with `parseParams` and the same Route that builds the link. It returns a result instead of throwing, so you decide how to respond to invalid input:

```ts
const searchParams = new URLSearchParams("q=lamp&page=2");

const result = parseParams(app.ItemSearch, searchParams); // was: const page = searchParams.has("page") ? Number(searchParams.get("page")) : undefined;
```

Here `result` is `{ success: true, data: { q: "lamp", page: 2 } }`.

Use `parseParamsOrThrow` instead when invalid input is a programming error, such as route params your router has already matched to the Route. It returns the data directly and throws a `UrlToError` otherwise:

```ts
const { id } = parseParamsOrThrow(app.Item, { id: "42" }); // was: const id = String(params.id);
```

Here `id` is `"42"`. [Reverse parsing](#reverse-parsing) covers sources, schemas, and template-only Routes in full.

### 5. Give each external system its own Route Set and Origin

Links to external systems get the same checks as your own. Give each system its own Route Set, and create its url-to with that system's Origin:

```ts
export const support = defineRouteSet("support", {
  Article: route("/articles/{articleId}"),
});

export const supportUrlTo = createUrlTo(support, "https://support.example.com");

supportUrlTo(support.Article, { articleId: "123" }); // was: `https://support.example.com/articles/${articleId}`
```

This returns `"https://support.example.com/articles/123"`. For a legacy third-party URL with a fixed query string, see [Templates](#templates), which shows how to model one exactly.

### Adopting in a Next.js app

In a Next.js app, the steps above apply with a few differences. First, [register your app's `ParamMap`](#1-register-your-apps-parammap) and [generate the route types before type-checking](#2-generate-the-route-types-before-type-checking), as the Next.js section describes.

Then declare your app's Route Set with `defineNextRouteSet`, and create its path-to and url-to with `createNextPathTo` and `createNextUrlTo`. Each template is checked against your app's Next route patterns as you convert its Route:

```ts
import { route } from "@envylabs/url-to";
import {
  createNextPathTo,
  createNextUrlTo,
  defineNextRouteSet,
} from "@envylabs/url-to/next";
import { z } from "zod";

// was: export const app = defineRouteSet("app", {
export const app = defineNextRouteSet("app", {
  Item: route("/items/{id}"), // app/items/[id]/page.tsx
  ItemSearch: route("/items{?q,page}", {
    params: z.object({
      q: z.string().optional(),
      page: z.coerce.number().int().positive().optional(),
    }),
  }), // app/items/page.tsx
  Robots: route("/robots.txt", { next: false }), // not a Next route pattern
  User: route("/users/{userId}"), // app/users/[userId]/page.tsx
});

export const pathTo = createNextPathTo(app); // was: createPathTo(app)
export const urlTo = createNextUrlTo(app, "https://www.example.com"); // was: createUrlTo(app, "https://www.example.com")
```

- **Only the Routes it contains are checked.** A Next Route Set doesn't have to cover every page in your app, so you can convert a few Routes without declaring the rest first.
- **Paths that aren't Next route patterns** keep `next: false`, such as `/robots.txt`, paths handled by middleware, or Pages Router API routes. See **Opting out** under [Define a Next Route Set](#3-define-a-next-route-set).
- **With `typedRoutes` on**, the path-to returns Next's `Route` for a checked Route, so its results and the plain-string links that remain go to `Link`, `router.push`, `redirect`, and `Form` side by side. A `next: false` Route's path is a plain `string`:

  ```ts
  pathTo(app.Item, { id: "42" }); // "/items/42", typed as Next's Route
  pathTo(app.ItemSearch, { q: "lamp", page: 2 }); // "/items?q=lamp&page=2", typed as Next's Route
  pathTo(app.Robots); // "/robots.txt", typed as string
  ```

- **A path prefix is the `basePath`.** If your app is served under a `basePath`, keep it out of the templates and the Origin, and pass it to `createNextUrlTo`, as Next.js steps [4](#4-build-paths-with-createnextpathto) and [5](#5-build-urls-with-createnexturlto) describe:

  ```ts
  createNextUrlTo(app, "https://www.example.com/app"); // TypeError: Invalid Origin: must not include a path

  const urlTo = createNextUrlTo(app, "https://www.example.com", {
    basePath: "/app",
  });

  urlTo(app.User, { userId: "7" }); // "https://www.example.com/app/users/7"
  pathTo(app.User, { userId: "7" }); // "/users/7"
  ```

## API summary

From `@envylabs/url-to`:

| Export                                       | Description                                                                                                          |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `route(template, { params?, meta?, next? })` | Declares a Route.                                                                                                    |
| `defineRouteSet(name, routes)`               | Groups Routes into a named Route Set.                                                                                |
| `createPathTo(routeSet)`                     | Creates a path-to: `(route, params?) => string`.                                                                     |
| `createUrlTo(routeSet, origin)`              | Creates a url-to: `(route, params?) => string`. Throws a `TypeError` for an invalid Origin.                          |
| `parseParams(route, ...sources)`             | Validates incoming Route Parameters: `{ success: true, data } \| { success: false, issues }`.                        |
| `parseParamsOrThrow(route, ...sources)`      | Like `parseParams`, but returns the data and throws a `UrlToError`.                                                  |
| `createUrlMatcher(routeSet, origin)`         | Creates a URL matcher: `(route, url) => ParseParamsResult \| undefined`. Throws a `TypeError` for an invalid Origin. |
| `createPathMatcher(routeSet)`                | Creates a path matcher: `(route, path) => ParseParamsResult \| undefined`.                                           |
| `UrlToError`                                 | Thrown for invalid Route Parameters; exposes `route`, `routeSetName`, and `issues`.                                  |

Types: `Route`, `RouteSet`, `RouteDefinition`, `RouteParameters`, `PathTo`, `UrlTo`, `UrlMatcher`, `PathMatcher`, `ParamsSource`, `ParseParamsResult`, `UrlToIssue`.

From `@envylabs/url-to/next`:

| Export                                             | Description                                                                                           |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `Register`                                         | Augment with your app's `ParamMap`.                                                                   |
| `defineNextRouteSet(name, routes)`                 | Groups Routes into a Next Route Set, checked against the registered `ParamMap`.                       |
| `createNextPathTo(routeSet)`                       | Creates a Next path-to, returning Next's `Route` (or `string` for `next: false`), without `basePath`. |
| `createNextUrlTo(routeSet, origin, { basePath? })` | Creates a Next url-to, returning a `string`, with `basePath`.                                         |

Types: `NextRouteSet`, `NextPathTo`, `NextUrlTo`, `NextUrlToOptions`.

## License

[MIT](./LICENSE)
