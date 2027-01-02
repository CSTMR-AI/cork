# Standard library

Import a module by name. The compiler ships its source, signatures, examples and laws. Use `cork library` to list modules, `cork library Text` for a particular API or `cork library Prelude` for the names always in scope. Add `--json` to consume the same information programmatically.

Search by task with `cork find "round money"`. The [offline playground](../playground/README.md) lets you try and change every operation with the same source as `cork find`.

```crk
module Tags export (counts)
import Text
import Dict

counts : Text -> List((Text, Int))
counts(s) = s |> Text.lower() |> Text.words() |> Dict.frequencies() |> Dict.entries()

test "keys are sorted by Unicode scalar value" do
  expect counts("Tea  pie\nTEA") == [("pie", 1), ("tea", 2)]
end
```

Save as `Tags.crk` and run `cork verify Tags.crk`. Inspect `cork show Dict.frequencies --library` for its implementation and examples. Search by signature with `cork search "Text -> List(Text)" --library`. Include module prefixes on types when using a qualified import, for example `Dict.Dict(Text, Int)`. A local module or explicit search path wins when it has the same name. Keep a single definition of a module across an import graph. A bundled module imports its own neighbours first.

| Module | What to use it for | Details |
|---|---|---|
| [Trace](Trace.crk) | Check event order, forbidden operations and exactly-once counts in provider snapshots | Pass a list of values supporting Eq. Use list equality for an exact trace. |
| [Text](Text.crk) | Unicode casing, NFC and NFKD, literal replacement, split and join, categories, searching | Scalar offsets start at zero. End offsets are exclusive. Negative slice indices count from the end. Combining sequences and emoji clusters can span multiple scalars. Case mappings are locale independent. `digits` keeps ASCII digits. |
| [List](List.crk) | Indexing, ranges, batches, partitions, scanning, reduction, fallible traversal | `range` excludes the upper bound. `chunks` returns an empty list for nonpositive size. `sequence` preserves the first error. `unique_by` requires Eq and compares against earlier keys. Use Set for ordered keys in large collections. |
| [Maybe](Maybe.crk) | Optional values, lazy fallbacks, combining two inputs, conversion to Result | Supply a zero-argument function for deferred work. Use `default_to` when already holding the fallback. |
| [Result](Result.crk) | Mapping errors, recovery, combining fallible values, separating successes from failures | `partition` preserves input order on each side. For effects, use a block or `attempt` before processing the Result. |
| [Dict](Dict.crk) | Keyed data, grouping, frequency counts, updating or merging | Persistent AVL tree with logarithmic lookup, insertion and removal, constant-time size and ascending iteration. Last binding wins. `update` can remove a key by returning None. `same` compares bindings. |
| [Set](Set.crk) | Membership, union, intersection, difference, subsets | Persistent ordered set. Use `same` to compare contents and `to_list` for ascending values. |
| [Number](Number.crk) | Exact cents, decimal ratios, mean, median, rounding, integer powers, gcd, lcm | Round ties to even. `percent` takes part and total, returning None on a zero total. Parse Float only when binary rounding is appropriate. |
| [Money](Money.crk) | Currency-safe arithmetic, comparisons and conversion | Amounts count exact minor units. `rate` requires a positive numerator and denominator. `convert` rounds ties to the nearest even minor unit. |
| [DatabaseErrors](DatabaseErrors.crk) | Write conflicts, unique violations, lost connections and unknown commits | List them after `fails` on an [owned table](../SPEC.md#64-owned-tables). The database adapter reports them. |
| [Date](Date.crk) | ISO calendar dates, day and month arithmetic, UTC milliseconds | Gregorian years 0001–9999. Strict YYYY-MM-DD. Missing days clamp to month end in month arithmetic. Monday is 1. Time zones and clock reads belong to the host. |
| [Csv](Csv.crk) | Comma-delimited text with quotes, embedded newlines and optional final newline | Parse returns a Result with a zero-based scalar offset on malformed input. A row with no fields encodes as one empty field. Preserve input text verbatim inside quotes. Quoting alone cannot prevent spreadsheet formula evaluation. |
| [Logging](Logging.crk) | The `Log` service: structured entries with a level, a message and typed fields | Import it. The host supplies `real_log` or `log_sink(write)`, and the [services guide](../../docs/services.md#write-structured-logs) shows pino. Mark secrets and personal data `Sensitive`. Keep them out of messages. |
| [Json](Json.crk) | Ordinary JSON with exact numbers and typed field readers | Scalars, arrays and ordered object entries. Explicit errors for syntax, missing data and type mismatches. |
| [Url](Url.crk) | UTF-8 component escaping, paths, ordered query parameters and fragments | `parse_query` consumes a query string, treats plus as space, keeps duplicates and rejects malformed escapes. `path` escapes individual segments. A browser can still normalize dot segments. |
| [HttpClient](HttpClient.crk) | HTTP requests with a status and body text in return | Every status is a response. `NetworkFailure`, `BadResponse` and `RequestRefused` are typed failures. Use `Clock.timeout` to limit a call. |
| [HttpFetch](HttpFetch.crk) | The `network` provider for `HttpClient.Http` | Import it so the build includes the provider. The host supplies an `http_client.exchange` callback, such as the [Node adapter](#call-an-http-service). |
| [HttpServer](HttpServer.crk) | Requests and replies for a function that answers web requests | The program chooses every status. `decode_body` takes your JSON decoder and fails with `InvalidBody`. Path segments are decoded and are not safe file paths. |
| [TimeZone](TimeZone.crk) | Instants in named zones, local times across daylight-saving changes, locale formatting | `resolve` returns `Unique`, `Skipped` or `Repeated` and chooses nothing. Instants are Unix milliseconds. Instants, and readings to resolve, lie at least one full day inside years 0001–9999. |
| [TimeZoneHost](TimeZoneHost.crk) | The `host_zones` provider for `TimeZone.Zones` | The host supplies `time_zone` callbacks. [The adapter](../adapters/time-zone.mjs) uses `date-fns` 4.4.0 and `@date-fns/tz` 1.5.0, which the application installs with the locales it allows: `timeZones({ locales: { 'en-AU': enAU } })`. Each answers `{tag,args}` with `Done(value)`, `NoZone` or `Invalid(text)`. For `format` the value is `Formatted(text)` or `NoLocale`, each in the same shape. A zone that does not start with an ASCII letter, such as `+10:00`, is an `UnknownZone`, and a request outside that range is an `InvalidTime`. Neither reaches a callback. `Invalid` for a checked request, or an answer that cannot fit it, is a `ZoneFailure`. Formatted text is only checked with `Text.is_blank`. The adapter is synchronous by design, and a callback may also return a promise. |
| [SignIn](SignIn.crk) | Sign-in token verification that yields an opaque `Identity` | Expired, wrongly signed, unsigned, wrong-issuer and wrong-audience tokens are separate typed failures. Only this module can make an `Identity`. The host supplies a `sign_in.verify_token` callback and is trusted to verify. `lang/adapters/sign-in.mjs` provides one over `jose`. `sign-in-fake.mjs` is for tests only. |

**Keep or discard separators.** `Text.segments("A  B", Text.is_space)` produces `["A", "  ", "B"]`. Concatenating the results always yields the input. Use `Text.tokens` to keep only non-separator runs, or prelude `split` with a literal separator to preserve empty fields. `Text.cut` splits at the first occurrence of a nonempty literal, returning None when absent. `Text.trim` handles Unicode whitespace using the ECMAScript whitespace and line terminator classes. The prelude `trim` handles space, tab, CR and LF. `Text.span` and `List.span` return the longest matching prefix and the remainder. For adjacent groups of any element type use `List.runs_by(xs, key)`. The key needs Eq and is computed once per item.

## Look up a task

Search a local index of names, summaries and types with `cork find`. It recognizes common terms such as “dictionary lookup”, “format money” and “split by whitespace”. A short unqualified name can have multiple results. Compare `cork find trim` and `cork find Text.trim`. The latter selects the bundled Unicode operation. Check for similarly named local modules in the target project.

Each [example](../examples/reference) is a standalone Cork test. Run this in a new directory with the compiler on PATH.

```sh
cork find "round money" --limit 2
cork find Number.to_cents --source > Example.crk
cork verify Example.crk --fresh
```

Use `--json` to retrieve `matches` with name, signature, summary and source. The default page size is five, `--limit` allows 1 to 50 results and `--offset` is zero-based. An empty page is a successful lookup. A missing exact name with `--source` exits with status 1. Results come from local keyword matching with a small set of synonyms and may match only part of the request. Use `cork search` for type-directed matches or `cork context Text.words --library` for the implementation alongside its example.

## Read a JSON API response

Pass the original body to Cork as Text. For a fetch response, use `await response.text()`. A prior JavaScript parse can round a long identifier before Cork sees it. The [order example](../examples/wire/Order.crk) reads a list of typed lines with exact IDs and prices, ignoring unrelated fields. Run its [TypeScript client](../examples/wire/read.mts) on Node.js 24 from the repository root.

```sh
./lang/cork verify lang/examples/wire --all --fresh
./lang/cork build lang/examples/wire
node lang/examples/wire/read.mts
```

The client prints `9007199254740993 12.340000`.

* `Json.parse` returns `Result(Json.Value, Json.Problem)`. Malformed input gives `Invalid(offset, reason)` with a zero-based Unicode scalar offset. Errors in a string or number point to the start of that token. Text must contain valid Unicode scalars. The reader and writer accept up to 256 nested arrays and objects. Both work in memory. Limit large bodies at the host.
* `Json.read(text)` reads text into the type the caller expects, as in `load : Text -> Result(List(Order), Json.Problem)`. The compiler derives `Json.FromJson` for transparent types. A record is an object keyed by field name. In a sum with no payloads at all, a case is `"Name"`. In other sums a case with a payload is `{"Name": payload}`, with an array for several payloads, and one without is `"Name"`. A list is an array, a pair is a two-item array and `Maybe` is null or the value. An omitted `Maybe` field is `None`, other unknown fields are ignored and the last duplicate key wins. `Result`, error unions, functions and nested `Maybe` have no derived decoder.
* Write `implement Json.FromJson(T)` to replace the derived decoder for `T`. An opaque type has only the decoder its own module writes.
* `Json.decode_at(value, [Json.Key("items"), Json.Index(1), Json.Key("id")], Json.as_int)` reads the second item's ID. `Json.get` returns the selected value unchanged. Missing data gives `Missing(path)` and the wrong type gives `Expected(path, description)`. Paths also work with `Json.list_of` and custom readers.
* An explicit null is `Json.Null`. Use `Json.nullable(value, Json.as_text)` to accept null as `Ok(None)`. A missing field is still an error. `Json.field` selects the last duplicate key. `Json.as_object` preserves all entries in input order.
* `Json.Number` carries the original spelling. `as_int` accepts a plain integer, `as_decimal` a plain number with at most six fractional digits and `as_float` a number with a finite binary approximation. Choose Float only when rounding is acceptable. `Json.int` and `Json.decimal` construct numbers. `Json.stringify` validates number spellings, escapes text and writes compact JSON.
* For a round trip of a known transparent Cork type, the prelude's `encode` and `decode` use the [typed representation](../SPEC.md#9-javascript-target). Integers are decimal strings. Convert opaque dictionaries, sets and dates to entries, lists or ISO text before crossing that boundary.

## Call an HTTP service

Import `HttpClient` to call `Http.send`. Import `HttpFetch` too, so that the build writes its `network` provider to `HttpFetch.js`. In the host, import `httpClient` from `@cstmr-ai/cork/lang/adapters/http.mjs`. Start the application with `{ Http: network, Js: real_js }` and pass `httpClient({ origins: ['https://api.example.com'] })` as the `http_client` host group. The list holds every origin that the program may contact. Leave out a default port: the adapter refuses `https://api.example.com:443` at startup. Follow the [HTTP guide](../../docs/http.md) for a complete program.

* The origin list also applies to redirects. Only `accept`, `accept-language`, `content-language` and `content-type` headers follow a redirect to another origin.
* `Clock.timeout` and `app.stop()` abort the request. Nothing is retried, and a server may have acted on a request that failed or timed out.
* A body over `maxBytes` (10 MiB by default, after decompression) or one that is not UTF-8 is a `BadResponse`.
* In a JavaScript test, pass `fetch: fakeFetch(respond)` from `lang/adapters/http-fake.mjs`, where `respond` takes a standard `Request` and returns a `Response`. In a Cork test, supply your own `Http` provider.

The adapter is tested on Node.js 24 and does not support browsers.

## Answer a web request

Write a handler from `HttpServer.Incoming` to `HttpServer.Reply`. Leave out `fails`, so the checker rejects any failure you forgot to turn into a status. In the host, `requestHandler` from `@cstmr-ai/cork/lang/adapters/http-handler.mjs` turns it into a function from a standard `Request` to a `Response`. Pass `handle: (incoming, signal) => withSignal(app, signal).handle(incoming)`, so that a client that leaves cancels its own call.

* On plain Node, pass the handler to `nodeListener` from `@cstmr-ai/cork/lang/adapters/http-node.mjs` and the result to `createServer`. A framework that exposes the standard `Request` can call the handler in a route. The contract tests run on Node.js 24 and on Hono 4.13.28.
* `nodeListener` gives every request a `localhost` URL, because the client controls the `Host` header. Your server's `requestTimeout` limits slow uploads. A client that is still uploading may see a closed connection instead of the 413.
* `nodeListener(handler, report)` passes the original error to `report` when a handler or response body fails. Without `report`, it prints one fixed line that says what failed and nothing from the error, because an error can contain private data.
* Unreadable requests never reach Cork. The client gets 400 for a broken path, query, UTF-8 or `Content-Length`, 413 for a body over `maxBytes` (1 MiB by default), 415 for a compressed body, another charset or a `Content-Type` that is not a media type, and 501 for a method outside `Method`. A stopping application answers 503.
* A reply is invalid when its status is outside 200 to 599, HTTP cannot carry one of its headers, or it sets `Connection`, `Content-Length`, `Expect`, `Host`, `Keep-Alive`, `Proxy-Connection`, `TE`, `Trailer`, `Transfer-Encoding` or `Upgrade`, which belong to the server. A defect, an invalid reply or a failure that `handle` still declares becomes a plain 500 with no details. The required `report` callback receives the cause, which can contain private data.
* Path segments are decoded after splitting. The URL parser first resolves whole `.` and `..` segments, also when written `%2E`. A decoded segment can still contain `/`, `..` or a null character, for example from `..%2Fx`, so never use a segment as a file path without checking it.
* `decode_body` does not check `content-type`. An application that signs users in with cookies needs its own CSRF defence.
* To test without a server, call the handler with `new Request(...)`. In a Cork test, call `handle` with a record.

## Check the library

**Verification** runs the ordinary Cork tests and laws of imported modules. In the source repository use `./lang/cork verify lang/stdlib --fresh --all` for the complete library. The release suite also compares supported dates with UTC, stresses collection operations and tests custom ordering through the compiler.
