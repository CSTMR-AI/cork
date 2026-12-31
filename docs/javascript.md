# JavaScript and TypeScript

The library starter shows a plain function call. Now let Cork calculate a quote while TypeScript supplies product data. A customer buying two 299-cent items should see 598 cents. A promotion changes the lookup for just one request.

## Run the host starter

Start from a [local installation](getting-started.md#install-in-an-application) in an application directory.

~~~sh
npx --no-install cork init shop --template host
npx --no-install cork interop shop
npx --no-install cork build shop
node shop/shop.mts
~~~

The result is `598n 500n`. Node.js 24 can run this `.mts` example directly. The generated declarations in `shop/out` describe your API. Use a strict TypeScript check in your host project too. Running TypeScript through Node strips its types.

## Declare what the host supplies

The key part of `shop/src/Prices.crk` is the adapter declaration. The full module also exports the record and a pure price helper. Open the [complete Cork source](../lang/examples/host/Prices.crk) alongside this excerpt.

~~~text
foreign "host:shop" do
  lookup : Text -> Maybe(Item) needs Js fails JsError, BadData
end

quote : (Text, Int) -> Maybe(Int) needs Js fails JsError, BadData
quote(sku, quantity) = map(lookup(sku), item -> cents(item) * quantity)
~~~

`None` means the SKU was absent. A thrown exception or rejected promise becomes `JsError`. A callback returning the wrong shape raises `BadData`. These outcomes let a caller distinguish an empty result from a broken integration.

## Implement the callback

Here is `shop/shop.mts`. The generated `$Host` type checks the name, arguments and return type of each callback. The final `AbortSignal` belongs to the running call.

~~~ts
import { start, type $Host } from './out/Prices.js'
import { fromNullable, none, real_js, some, toNullable, unwrap, withApp } from './out/crk_runtime.js'

const host = {
  shop: {
    async lookup(sku, signal) {
      signal.throwIfAborted()
      return sku === 'tea' ? some({ title: 'Tea', price: 299, note: fromNullable('hot') }) : none
    }
  }
} satisfies $Host

export const prices = await withApp(start({Js: real_js}, {host}), async app => {
  const normal = toNullable(unwrap(await app.quote('tea', 2)))
  const promo = app.withHost({
    shop: { lookup: () => some({ title: 'Tea', price: 250n, note: none }) }
  })
  const discount = toNullable(unwrap(await promo.quote('tea', 2)))
  return [normal, discount]
})
console.log(...prices)
~~~

The normal view uses the startup lookup. `withHost` returns another view with the promotional lookup. The views share lifecycle and provider state. Use a separate application when you need separate state.

## Interpret the return value

| Cork | JavaScript at this boundary |
| --- | --- |
| `Int` | A BigInt comes back. Callers may supply a BigInt or a safe integer. |
| `Text` | A string |
| `Maybe(a)` | Use `some` and `none`, or `fromNullable` and `toNullable`. |
| `Result(a, e)` | Inspect the success or failure tag. `unwrap` throws on failure. |
| A pure, supported export | A direct synchronous call |
| An effectful application method | A promise resolving to a tagged result for language-level success or failure |

Invalid arguments can cause a `TypeError`. Cancellation, runtime defects and calls after shutdown can reject the promise. Handle those separately from typed failures. `withApp` stops the application after the body finishes, including exceptional exits. Await your calls inside it.

## Keep the boundary small

Use the host for an SDK, network call or browser API. Put pricing, validation and recovery policy in Cork. Forward the abort signal to cancellable work and settle the promise when work ends. A callback that never settles can stall shutdown.

Use `cork interop shop/src/Prices.crk --stub host:shop` for a starting implementation. For API responses [decode the raw text](data.md) before JavaScript can round an integer. The [interop reference](../lang/compiler/README.md) describes other supported data shapes, error identity and source maps.

## Call Cork once for a collection

In a build that supports the experimental `--batch` flag, run `cork build shop --batch`. From the starter directory, read prices in one call.

~~~js
import { $batch } from './out/Prices.js'
import { none } from './out/crk_runtime.js'

const items = [
  { title: 'Tea', price: 299, note: none },
  { title: 'Coffee', price: 450, note: none }
]
const prices = $batch.cents(items) // [299n, 450n]
~~~

Each eligible function takes a dense array in place of its first argument. Supply remaining arguments once for every row. For example, a two-argument search function can take a list of titles and one shared prefix. Results stay in input order. A fallible function returns a separate tagged result for each row, so one typed failure does not discard other results. Invalid host data or a runtime defect throws for the whole call.

Only direct synchronous exports with at least one argument participate. The starter's effectful `quote` method still runs on the application. Keep provider calls, cancellation and writes explicit. Large batches hold copies and can block the event loop. Measure representative sizes and split work when necessary.

Use the same flag with `cork build shop --batch --check` and `cork watch build shop --batch`. Keep the generated runtime and declarations together. Removing batch calls and rebuilding without the flag restores the ordinary API.

### Choosing a batch boundary

Batch independent rows when each needs the same transformation, such as computing one quote per kit from a nested list of parts. A search that filters and ranks a whole catalogue already crosses the boundary once. Keep the sort inside that call and measure the full query before changing the interface. Check ties and ordering as well as result counts.

Batch builds can reuse closed callbacks and concrete type bindings between rows. A callback that reads a row-specific value still captures that value. Retrying a write still needs an explicit idempotency policy. Use a stable key and test the case where a write succeeds but its reply is lost. For workflow traces, check forbidden events and duplicate writes alongside order.

### Ask the generated function which mode fits

An experimental `--batch` build gives each generated batch function a synchronous `guide()` method. Pass only boolean workload flags. The result contains `mode`, `reason` and an illustrative `example`. It reads no rows, starts no worker and never changes the chosen execution path. A blocked request has a null example. Inspect the reason and resolve the constraint before proceeding.

~~~js
import * as app from './out/Gallery.js'

const guide = app.$batch.filter_keys.guide
guide()                                         // ordinary
guide({ repeated: true })                       // prepared
const host = { node: true, json: true }
guide({ ...host, responsive: true })             // worker
guide({ ...host, bounded: true })                // blocked
guide({ ...host, bounded: true, independent: true }) // partitioned
~~~

| Workload | Choose | Check before use |
|---|---|---|
| One call, acceptable blocking | Ordinary export | Measure complete call time |
| Many calls on the same List or already encoded JSON | Prepared query | Keep a snapshot only while current |
| CPU work delays callbacks | Node worker | Include launch, serialization and shutdown in cold measurements |
| Whole inputs exceed memory and pages are independent | Partitioned worker | Limit page bytes and release consumed results |

Set `node` only for a Node host and `json` only for data that can cross the JSON boundary exactly. For prepared calls that flag selects `prepareJSON` with already encoded input. Use `independent` only after a test shows that joining page results gives the intended whole result, including ordering and failure semantics. The compiler cannot infer that fact from a List type. For example, never set it just to silence a blocked global sort.

Examples use the imported module `app`, the first ordinary argument `input`, a List `rows` or its JSON string `rowsJson`, and the remaining positional arguments `args` or their JSON array string `argsJson`. For worker examples create `worker` as shown below, supply a result consumer `consume`, and close the worker in a finally block. Partitioned examples also expect a lazy source `pages`. Treat snippets as documentation and check the generated declarations for exact types.

### Reuse a validated list

With `--batch`, a synchronous batch function whose first argument is a Cork `List` also has a `prepare` method. For a function `search : (List(Tile), Text) -> List(Int)`, prepare one catalogue and supply a different query each time.

~~~js
import { $batch } from './out/Gallery.js'

const search = $batch.search.prepare([
  { key: 1, title: 'Blue ink', rank: 2, visible: true },
  { key: 2, title: 'Amber', rank: 1, visible: true }
])
const blue = search('blue')   // [1n]
const amber = search('amber') // [2n]
~~~

Preparation validates and copies the list immediately. Later edits to the original list or its records have no effect. Each call checks the remaining arguments and returns one independent result, including the usual tag for fallible operations. Prepare a new one to reflect updates and drop references to the old closure to allow garbage collection.

The closure retains the copied list in memory. It does not cache query results or build a search index. Each invocation still runs the Cork function synchronously. Measure setup and queries together before adopting it.

If the input already arrives as JSON text, use `prepareJSON`. It parses without a reviver and validates the private result. On flat lists it can reuse the parsed storage. Keep using `prepare` for JavaScript objects. Stringifying them first can invoke getters, omit invalid fields and lose precision. JSON numbers follow JavaScript parsing rules. Use safe whole numbers for Int fields and use `prepare` with BigInts for larger integers.

~~~js
const find = $batch.search.prepareJSON('[{"key":1,"title":"Blue","rank":2,"visible":true}]')
const rank = $batch.rank_keys.reuse(find)
rank() // [1n]
~~~

`reuse` accepts a prepared query from the same generated module with the same first List type. It checks compatibility at runtime. Each derived query retains the original snapshot until you drop it. No query exposes the underlying rows.

Cork Text requires well-formed Unicode. Both build modes reject a lone surrogate at the boundary. If replacement is appropriate, call JavaScript’s `toWellFormed()` before passing the string to Cork. For example, an isolated high surrogate followed by U+10400 becomes U+FFFD followed by U+10400. Lowercasing then maps U+10400 to U+10428. NFC alone does not repair malformed UTF-16.

For highlighting, Cork text offsets count Unicode scalars. Lowercasing and normalization can change the number of scalars. Apply offsets to the same transformed string that you searched. JavaScript string offsets count UTF-16 code units, and a displayed grapheme can contain multiple scalars.

### Isolate repeated queries in a Node worker

For a large synchronous operation, the experimental `--batch` build includes `crk_worker.js` and its TypeScript declarations. On Node 24, import the helper explicitly from the same ESM output directory. The browser runtime does not import it. Choose a trusted local module by its sibling filename.

~~~js
import { createBatchWorker } from './out/crk_worker.js'

const worker = createBatchWorker('Gallery.js')
try {
  const tiles = '[{"key":1,"title":"Blue ink","rank":2,"visible":true}]'
  const search = await worker.prepare('search', tiles)
  try {
    const keys = await search.run('["blue"]')
    console.log(keys) // [1n]
  } finally {
    await search.release()
  }
} finally {
  await worker.close()
}
~~~

`prepare` takes the export name and JSON text for its first List argument. The worker parses, validates and owns a snapshot. `run` takes JSON text for the remaining positional arguments, defaulting to `[]`. Use `await search.runWith('rank_keys')` to run a compatible List-first export on the same worker snapshot. Supply any remaining arguments as a JSON array string in the second parameter. Both methods return independent results, including exact BigInts. The dynamic TypeScript API returns `unknown`. Check the result shape before use. Bad input rejects the request. Typed failures keep the ordinary tagged result.

If you already hold a large compact JSON array of records, `await worker.prepare('search', rowsJson, 'paged')` requests smaller transfers. The default `'whole'` sends a single message. The optional strategy tries splitting strings longer than 8,388,608 UTF-16 code units at compact record boundaries. The worker publishes one validated snapshot. If a tentative split fails, it discards partial rows and retries the original input to preserve parsing and error locations. This can add work for malformed or irregular data. The caller still holds the full encoded string. For predictable memory usage supply lazy pages with `preparePages`.

Use this path for JSON-compatible inputs. Numbers follow JavaScript JSON parsing rules. Use the synchronous API for exact integer inputs beyond the safe number range or host values with no JSON representation. Never stringify untrusted host objects to bypass descriptor checks. Serialization can invoke getters, omit fields or round numbers before validation. Prefer an existing JSON payload. If encoding trusted rows yourself, measure that work too and yield between chunks.

Requests execute serially in each worker. Reuse prepared queries, release old snapshots after their readers finish and close the worker when done. Closing terminates the worker and rejects outstanding requests. A worker isolates CPU execution but is not a security sandbox. Startup, data transfer and delivery of a large result can add latency and memory use. Measure both end-to-end time and callback delay.

### Ingest pages for one global query

When a global operation needs every row, use the experimental worker’s `preparePages` with an iterable or async iterable of JSON array strings. For example, ranking all tiles must preserve ties across page boundaries.

~~~js
const worker = createBatchWorker('Gallery.js')
try {
  const ranked = await worker.preparePages('rank_keys', pages)
  try {
    const ids = await ranked.run()
    await consume(ids)
  } finally {
    await ranked.release()
  }
} finally {
  await worker.close()
}
~~~

The worker validates each page before requesting another. Only a successfully completed input exposes a snapshot. Failure discards the partial collection. Input order is preserved and `runWith` can reuse the completed snapshot. The JSON rules above still apply to every page.

Supply pages lazily to avoid producing one giant JSON string. This bounds the size of each transfer. The worker still retains the complete validated list, and a global sort needs working memory. Check peak memory before use. Under a fixed budget, prefer independent partitions if the operation permits them.

### Stream individual records

For a slow producer, keep one pull outstanding. Cork installs one abort listener per active asynchronous iterator and waits for each transfer acknowledgement before requesting the next group. Cancellation can interrupt an outstanding asynchronous read. Synchronous JavaScript that blocks inside a pull must return before cancellation can run.

Use `prepareRows` when the source yields individual JSON values, such as a line reader over newline-delimited records. Each string must encode exactly one list element. Split arbitrary network chunks into complete records upstream. Pass the same abort signal to the reader and to Cork.

~~~js
const worker = createBatchWorker('Gallery.js')
try {
  const snapshot = await worker.prepareRows('rank_keys', lines, signal)
  try {
    await consume(await snapshot.run())
  } finally {
    await snapshot.release()
  }
} finally {
  await worker.close()
}
~~~

The client pauses the producer after 128 records or once buffered text reaches 1,048,576 UTF-16 code units, whichever comes first. A single record can exceed that target. The worker validates each group before the next pull. Failed input discards the partial snapshot. Errors identify the zero-based row. With a native `AbortSignal`, aborting interrupts a pending asynchronous pull. Closing the worker also interrupts that pull. Cork then discards any unpublished snapshot and requests cleanup with `return()`. It does so only for a producer it has opened and that has not finished by itself. If you abort while the worker is starting, a file or socket that you passed in directly is left untouched. Sharing the signal with it closes it in that case too. Rejection does not wait for a stalled upstream `return()`. A late upstream failure is observed without changing the outcome. The producer still owns its resources, so pass it the same signal to stop the underlying I/O. Synchronous JavaScript cannot be preempted during a blocking call. A signal-like object with only `throwIfAborted()` is checked at record and transfer boundaries.

This keeps the complete validated list for global operations, including stable sorts. If the source already supplies pages, use `preparePages`. When each partition is independent, `chunks` avoids retaining the global list.

### Rank a prepared collection

Use a global query for a stable ranking across all rows. For example, `map(sort_by(tiles, t -> t.rank), t -> t.key)` keeps equal ranks in source order. The opt-in batch implementation can reuse the temporary sorted array for the immediate map. Changing the returned IDs does not change the prepared rows. Integer ranking preserves wide signed keys without rounding.

If the data is already partitioned, `preparePages` or `prepareRows` can build one snapshot before sorting. Sorting each partition independently and concatenating results does not give a global ranking.

### Filter large text fields

On opt-in batch builds, eligible list pipelines can avoid a temporary lowercase copy for expressions such as `is_some(text_index(text_lower(page.body), "blue"))`. This optimisation covers fixed lowercase ASCII words of 1–32 letters in fields of at least 1,024 UTF-16 code units. A match on ASCII letters survives lowercasing. On Node hosts reporting Unicode 17.0, the generated match also handles the Kelvin sign (`K` → `k`) and dotted capital I (`İ` → `i` plus a combining dot). For example, `InK` matches `ink`, while `İnk` does not. Other Unicode versions and hosts without version information use native whole-string lowercasing on non-ASCII text. Dynamic queries retain the ordinary membership path.

This reduces temporary storage on some workloads. It can cost more CPU on long misses. Measure peak RSS and elapsed time on representative inputs. A successful memory check on one fixture gives no guarantee for larger inputs, Unicode-heavy data or a large result.

### Process independent partitions

For a large filter or map, feed the worker a lazy sequence of JSON lists. The experimental `chunks` iterator accepts synchronous or asynchronous sources. It pulls one partition at a time, validates and runs it in one worker exchange, and yields an independent result without retaining a snapshot. Keep the same worker open across partitions.

~~~js
const worker = createBatchWorker('Gallery.js')
try {
  for await (const keys of worker.chunks('filter_keys', pages, '["blue"]')) {
    await consume(keys)
  }
} finally {
  await worker.close()
}
~~~

Here `pages` supplies JSON strings containing arrays of tiles. `consume` should finish each output before requesting another. Bound individual page sizes in bytes as well as row counts. Holding the full input or accumulating all results can defeat the memory savings.

Choose this method only when concatenating partition results preserves the whole-list answer. Sorting pages separately does not give a global sort. A later invalid page or failed request stops iteration after earlier pages may have been delivered. Stage effects separately when all-or-nothing processing matters.

## Generate a complete host table

Run `cork interop shop/src/Prices.crk --host` to print a JavaScript template that includes imported host callbacks. Save it beside the entry source as a new `.mjs` file. Replace each throwing body, preserve the signal parameter and check with TypeScript using `--allowJs --checkJs --strict --noEmit` and your normal module settings. Import the generated `host` and pass it to `start({ Js: real_js }, { host })`. A successful type check alone cannot establish that the bodies have been implemented.

Use `--out DIR` to match a custom build location. With `--json`, read `stub.relativeTo` and `stub.code`. This command writes no files. The table covers the entry's imported graph. A separate provider supplied at startup may require additional callbacks.

## Convert and dispatch whole collections

With `cork build --batch`, exported concrete data types that have `from` also have `fromMany`. Use it when JavaScript needs a validated copy of a collection. In the shop starter, `Item.fromMany(items)` returns copied records with exact BigInt prices. Pass the original rows directly to `$batch.cents` if you only need the prices. Preconverting them would copy them twice.

For flat records of up to 32 `Int`, `Text` and `Bool` fields, `fromMany` validates the input and constructs the final host record in one pass. Each output is a separate writable copy. Numeric inputs must be safe integers or BigInts. Getters, extra keys and malformed text still fail. Nested records use the general conversion path.

Variant types with `match` gain `matchMany`. For example, suppose an inventory module exposes `Add(Item)`, `Remove(Text)` and `Reset` as variants of `Action`.

~~~js
import { Action } from './out/Dispatch.js'

const labels = Action.matchMany(actions, {
  Add: item => item.title,
  Remove: title => 'Remove ' + title,
  Reset: () => 'Reset'
})
~~~

Supply an ordinary dense array and one own function per constructor, including unused constructors. The helper snapshots the handlers and validates and copies all inputs before calling any handler. An invalid final row therefore prevents the first call. Handlers run synchronously in array order. A handler that throws stops subsequent calls. Earlier effects remain. A handler that returns a promise puts that promise in the results without waiting. Use an explicit asynchronous workflow for ordered writes or cleanup.

Use bounded chunks if a full snapshot is too large. Validation then applies separately to each chunk. To roll back, replace the collection helpers with scalar conversion and dispatch before dropping the build flag.

## Await host actions in order

With `--batch`, a variant helper also provides `matchManyAsync`. Use it when the next callback must wait for the previous callback to settle. For example, an action type with constructors `Put(Int)` and `Clear` can drive an asynchronous store.

~~~ts
import { Action } from './out/Orders.js'

const controller = new AbortController()
const commands = [Action.Put(7), Action.Clear()]
const results = await Action.matchManyAsync(commands, {
  Put: (value, signal) => store.put(value, signal),
  Clear: signal => store.clear(signal)
}, controller.signal)
~~~

The last argument to every callback is an AbortSignal, including callbacks for constructors with no payload. Pass a signal to the dispatcher to control cancellation or omit it to use a fresh signal. The generated declaration infers the union of the awaited return types. Results are in input order.

All rows and the complete handler table are checked and copied before dispatch. A thrown exception or rejected promise stops dispatch with the original error. Aborting signals the active callback and prevents subsequent calls. The dispatcher waits for that callback to settle. If it rejects, its error wins. Otherwise cancellation rejects with the signal's reason. A callback that ignores cancellation and never settles can stall completion.

Completed writes remain in effect. Use transactions or idempotent handlers if recovery is required. Keep using `matchMany` for synchronous dispatch. The async helper does not change application scheduling or foreign callback contracts.

### Passing ordinary objects to bulk converters

Pass dense arrays of plain data records. Cork checks own keys, including hidden and symbol keys, and rejects accessor properties without calling them. A proxy can still run its own key and descriptor traps. Keep inputs stable throughout conversion. Every returned host record remains independently writable. Use a prepared snapshot for repeated queries over the same list.

### Cancelling a page source

With the opt-in worker, pass the same `AbortSignal` to the producer and the consumer. Use `worker.preparePages(name, pages, signal)` for a single global snapshot or `worker.chunks(name, pages, argsJson, signal)` for independent pages. Keep the third argument of `chunks` as JSON text, for example `'[]'`.

~~~js
async function readPages(worker, pages, signal, consume) {
  for await (const ids of worker.chunks('rank_keys', pages, '[]', signal)) {
    await consume(ids)
  }
}
~~~

This example ranks **within** each page. For global ranking, await the complete snapshot before publishing any result and release it in a `finally` block. An abort cannot undo a page already consumed. Breaking the loop requests iterator cleanup and waits for it. An abort during that wait ends it, even when the cleanup itself made the abort. The rest of the cleanup still runs, but the loop does not wait and does not report its errors. In a `finally` block, finish the cleanup first and abort last. Close the worker when all users are finished.

A real AbortSignal can interrupt a pending asynchronous read. A polling-only object with `throwIfAborted()` is checked between steps. A synchronous pull must return before cancellation can run. An external resource that ignores the signal can keep working after Cork has stopped waiting for it.

An abort does not wait for the worker, but it does not stop the worker either. The page or group already sent is still processed. Later calls to `chunks`, `preparePages` and `prepareRows` wait for that to finish before they send anything, so retries with a deadline do not build up a queue. You can abort that wait too, and Cork then lets go of the call's input at once. To stop a long query, close the worker.

An abort that arrives before `prepareRows` or `preparePages` reports success always wins, so an aborted call never leaves you a snapshot to release. With `chunks`, an abort in the last moment before a page is delivered can still deliver that page. The next step of the loop then reports the abort.

### Preserve host method-call order

Keep a JavaScript call such as `target.client.send(input.value)` intact inside the host adapter when property reads may fail. A null receiver or a throwing method getter fails before the argument getter runs. If lookup returns `undefined`, JavaScript still evaluates the arguments before reporting a non-callable method. Moving the argument read earlier can change which exception escapes. Extracting the method can also lose its receiver. Exercise each path in a host parity test.

When a batch input fails, follow the row index and field in the diagnostic. Check the first invalid field before later ones. An `Int` input can use an exact BigInt or a safe integer Number. Converting a rounded unsafe Number to BigInt cannot recover lost digits. Supply the original exact value instead.

### Measuring result delivery

Measure input production and snapshot preparation separately from the query. A large list of returned identifiers may take less time to deliver than the input takes to serialize. Reuse an unchanged prepared snapshot when several queries need it. Release it once the last query finishes. Compare smaller and larger pages with realistic text widths and check peak memory before selecting a page size. Count startup and shutdown when the worker is short-lived.

A larger page can reduce round trips and still exceed the memory budget during preparation. In the synthetic wide Unicode study, a 512-row page configuration crossed 256 MiB. Exclude that configuration from a 256 MiB evaluation. Start with smaller pages and measure the full process on representative inputs. A page count by itself does not bound memory.
