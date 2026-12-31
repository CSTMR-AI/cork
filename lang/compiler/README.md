# JavaScript compiler and runtime

From the repository root, use Node.js 24. The CLI has no npm dependencies.

```sh
./lang/cork run lang/examples/first.crk
./lang/cork build lang/examples/first.crk --out /tmp/crk-example
node --input-type=module -e 'import { main } from "/tmp/crk-example/first.js"; console.log(main())'
./lang/cork build lang/examples/shop/Orders.crk --out /tmp/crk-shop
node --test --test-isolation=none lang/checker/*.test.mjs lang/compiler/*.test.mjs lang/verify/*.test.mjs
```

The first command prints `42`. Calling the generated function directly returns the JavaScript bigint `42n`. The example is checked against [Sample 0](../SAMPLES.md#0-first-program-to-run) in the test suite.

See [project builds](../README.md#build-a-project) for multi-entry projects, output ownership and manifest discovery.

## Commands

* `cork build FILE` checks the file and emits the module and its declarations alongside `crk_runtime.js` and `crk_runtime.d.ts`. The destination defaults to an `out` directory beside FILE. A named module must match its file stem. Keep the generated files together and load the JavaScript as ES modules.
* `cork run FILE` builds in a temporary directory, imports the generated module, runs nullary main and removes that directory. With `--out DIR` it keeps the output there. A named module must export main. The CLI supplies Console and a real Clock. The result goes to stdout. An uncaught typed error goes to stderr with status 1. Build errors, defects and frame-limit failures use status 2.
* Both commands accept `--max-frames N`. The default is 1,000,000. Try `--max-frames 1` on the example. The tail call to double reuses main's frame.
* The same executable accepts the [front-end commands](../checker/README.md).

## Debug generated JavaScript

Use `--source-map` for local builds. Run this example from the repository root.

```sh
./lang/cork init /tmp/crk-debug --template library
./lang/cork build /tmp/crk-debug --source-map
node --enable-source-maps /tmp/crk-debug/report.mjs
./lang/cork build /tmp/crk-debug --source-map --check
```

Open the generated JavaScript in a debugger that understands source maps, or launch the JS client in the VS Code Node debugger. Set a breakpoint in a Cork equation. The map points from executable JavaScript back to expressions, bindings and patterns. Use `cork watch build --source-map` to keep positions current as you edit.

The switch works with single-file and project builds. Each compiled module includes a version 3 inline map with a relative URL for the .crk file. The original file must be available to see source text. Debug maps can reveal directory names. Leave the flag off for a production build. A normal project build replaces previously generated debug output. The runtime and declarations have no mappings.

The JavaScript debugger sees the active generator and scheduler. The scheduler stores suspended Cork calls in its own frames, so JavaScript stack traces can omit Cork callers. Use [failed claim positions](../verify/README.md#locate-a-failed-claim) when debugging a test.

## How execution works

`build.mjs` consumes the checked module graph and writes the artifacts. `emit.mjs` generates JavaScript generator functions from checked equations. Language calls yield requests to the runtime. The scheduler holds the suspended generators in explicit frames and resumes each task until a wait or completion. It uses one event loop for simulated and real time. Built-in collection operations run callbacks through the same frame machinery.

The generated runtime combines `scheduler.mjs`, `values.mjs`, `boundary.mjs` and the compiled language prelude. The fragments share a module scope in the output. Synchronous public wrappers copy supported monomorphic data across the boundary. Functions with declared failures return a tagged Result. The `__crk` export is an internal launcher for the CLI and tests. It accepts trusted language values and bypasses wrapper validation. Do not expose that launcher to untrusted callers.

## Scope

Build and run follow imports from the entry file. Add `--path DIR` once per extra source directory. Each import searches its own directory first. The shop build emits Orders and Shopping, each with JavaScript and declarations, and one shared runtime. Generated modules import dependencies by relative path. The internal `__install` hook links definitions and providers once per graph, including dependencies reached through multiple paths.

Ordinary builds omit tests, laws and contracts. The [verification runner](../verify/README.md) compiles them in a temporary build. Application scopes are available through the generated start function. Foreign imports require a trusted JavaScript adapter, as described below.

## Services and time

A supply installs its providers together. Their methods retain the provider map of that supply, so nested calls cannot redirect dependencies. Each entry gets fresh state. Child tasks share it until they finish cleanup. The scheduler uses integer milliseconds for simulated time and monotonic deadlines for real waits. Defects cancel siblings before unwinding and the first defect remains the host result even if a cleanup fails. See [the stock example](../examples/stock.crk) and [decision 15](../DECISIONS.md#15-services-contracts-and-scheduled-cleanup).

## Run the Sample 8 page

```sh
./lang/cork verify lang/examples/todos/Todos.crk
./lang/cork build lang/examples/todos/Todos.crk
python3 -m http.server 8000 --bind 127.0.0.1 --directory lang/examples/todos
```

Visit http://127.0.0.1:8000/ to see `1 of 2 done`. The page creates a Store application, adds two items, toggles the first, reads the status and stops the application. Each start creates fresh state. Pass host service tokens from the runtime beside the generated module. Use the service name as a supply key or the module-qualified name for ambiguous services.

Effectful wrappers resolve to Ok or Err. Invalid inputs reject with TypeError. Stop cancels active calls and waits for cleanup. Calls reject with CrkCancelled on cancellation, CrkDefect on a runtime fault and CrkStopped after shutdown. For exported concrete transparent data, encodeTodo and decodeTodo illustrate the JSON helpers. The encoder returns text and the decoder returns a copied value or throws on invalid input.

## Foreign imports

Build only trusted projects. Build and verification load the declared adapter modules in a Node process to inspect their named exports. Module initialization runs at this point. Keep external effects inside the exported functions. The checker alone does not load JavaScript.

Resolve relative imports beside the declaring source and installed package subpaths through Node's ESM resolver. The generated Node module uses the resolved path relative to the output directory. Browser packages need an import map. Startup repeats the named export checks. Supply `Js: real_js` for an application that reaches a foreign declaration.

A function receives copied arguments followed by an AbortSignal. It can return data or a Promise. Calls translate throws and rejections to JsError and malformed data to BadData. On cancellation the host signals abort, waits for settlement and discards the result. Use acquiring ensure for resources requiring release. An adapter that never settles can block stop indefinitely.

Run `node --test --test-isolation=none lang/compiler/foreign.test.mjs` for the Sample 6 integration fixture. It creates a temporary adapter and uses no real account.

## Application-supplied callbacks

Read [the Cork module](../examples/host/Prices.crk) and [the TypeScript client](../examples/host/shop.mts) together. Run the example from the repository root with Node 24.

```sh
./lang/cork interop lang/examples/host/Prices.crk
./lang/cork build lang/examples/host/Prices.crk
node lang/examples/host/shop.mts
```

The expected prices are `598n 500n`. A `foreign "host:shop"` declaration binds `shop.lookup` to JavaScript supplied by the caller. The build reads no external module for this declaration. Use the generated type to check both the input and return shape.

```ts
import { start, type $Host } from './out/Prices.js'
import { real_js, some, none, withApp, unwrap } from './out/crk_runtime.js'

const host = {
  shop: {
    lookup: (sku, signal) => {
      signal.throwIfAborted()
      return some({ title: sku, price: 299, note: none })
    }
  }
} satisfies $Host

const price = await withApp(start({ Js: real_js }, {host}), async app =>
  unwrap(await app.quote('tea', 2)))
```

* Pass a complete host in the second argument to `start` for startup validation. TypeScript checks callbacks in the program and callbacks introduced by supplied providers. Pass ordinary own data properties holding functions, without getters. Copying the binding table leaves closures and any captured host state under your control.
* For concurrent requests with different callbacks, call `app.withHost({shop: {lookup}})`. The view inherits startup callbacks for omitted methods. Supplying only some callbacks is supported, including starting with no host. Reaching a missing callback rejects with CrkDefect. The view shares provider state and shutdown with its parent. Use a new application for a fresh provider state.
* Await work within `withApp`. It stops the application even when the body throws. Stop signals cancellation and joins in-flight work, including calls on views.
* Callbacks receive bigints for Int and Duration and may return safe integer numbers. Duration cannot be negative. Every callback receives a final AbortSignal. Use a native Promise for asynchronous work and settle only after all work finishes.
* `some`, `none`, `fromNullable`, `toNullable`, `ok` and `err` bridge common data. `unwrap` returns the success value or throws CrkFailure with the typed error on `.value`. An original JavaScript error propagated unchanged through JsError is rethrown by identity. Inspect Result directly when recovery depends on the failure tag.
* `decimalFromString` and `decimalToString` preserve all six fractional places. `toSafeNumber` refuses to round large bigints. Boundary mismatches identify the argument or callback result and the path to the failed check.

## Construct and match data from JavaScript

An explicitly exported, concrete type with a visible representation gets a JavaScript value under its type name. TypeScript can import the type and the methods together. For example, after `./lang/cork build lang/examples/wire`, a client next to Order.crk can use these methods.

```ts
import { Step } from './out/Json.js'
import { Line } from './out/Order.js'

const path: Step[] = [Step.Key('items'), Step.Index(1), Step.Key('price')]
const parts = path.map(step => Step.match(step, {
  Key: key => key,
  Index: i => '[' + i.toString() + ']'
}))
const line: Line = Line.from({ id: 7, price: { units: 12000000n } })
const checked = Line.tryFrom({ id: 'seven', price: { units: 0n } })
```

* Each variant has a constructor method. Call a nullary constructor with parentheses, for example `Value.Null()`. The result uses the same tagged object accepted by existing wrappers. For a declared error, use `NotFound.create(id)` to build the single-error shape. A union of errors with colliding names still requires qualified tags.
* `from` accepts the generated input type and returns a normalized copy, including bigint values for Int fields. Invalid input throws TypeError. `tryFrom` accepts unknown data and returns a Result containing the normalized copy or a message with a field path. In the example `line.id` is `7n` and `checked` contains an error at `Line.id`.
* `match` requires a handler for every variant. Each handler receives the normalized arguments in order. Only the selected handler is called. An incomplete handler table fails TypeScript checking and throws from JavaScript. Use plain objects with own methods.
* These convenience methods validate and copy data at the host boundary. For code operating on large values already returned by Cork, switching directly on `value.tag` avoids another copy.

## Inspect exports and scaffold adapters

`cork interop [FILE | DIR] [--json]` lists direct exports, fallible wrappers, application methods, providers, codecs, data helpers, constructor names and callback signatures. It explains restrictions such as generic parameters, function arguments and hidden representations. Wrap these in a concrete Cork function over transparent data when exposing them to JS.

`cork interop lang/examples/shop/StripeAdapter.crk --stub ./stripe.js` prints an ESM starter with JSDoc references to the generated module's `$Adapters` type. It works before the adapter exists and writes nothing. Review the template and replace throwing bodies with implementations. For a relative adapter, the imports assume the declared file location. For host or package templates, place the output beside the declaring source. Pass `--out DIR` to match a nondefault build directory. Generated `$Host` includes host groups across the current module's imports. Generated `$Adapters` includes only declarations in the current file.

Run `CRK_TSC="$(command -v tsc)" node lang/validate.mjs` with TypeScript installed to include strict checks of the example client, rejected calls and provider inference. The ordinary Node-only release suite still runs the example and its runtime assertions.

## Optional collection interface

See [the batch and host guide](../../docs/javascript.md#call-cork-once-for-a-collection). A batch build adds a frozen `$batch` table only to modules with eligible direct exports. Each method snapshots its arguments, runs rows sequentially in one scheduler operation and copies the outputs. A shared argument is converted once. The existing per-call frame limit applies to each row. Block arguments, generic functions, opaque values and application methods retain their usual restrictions. No existing scalar function changes signature.

In a source checkout run `node scripts/benchmarks/batch.mjs` for JSON measurements. Each workload checks 25,000 synthetic outputs against a JavaScript reference for every run. Timings cover public calls and conversions. They exclude fixture generation, compilation and comparison. Three warm-up rounds precede twelve timed rounds rotating presentation order. Repeat in fresh processes before drawing conclusions. Prefix checks are a small text workload. A complete search also depends on indexing, Unicode policy and rendering.

### Profile boundary costs

Run `node scripts/benchmarks/profile.mjs` with Node 24. Optionally append the path to a trusted checkout of the first batch compiler (b8fbf9e). This loads and runs the other checkout's compiler. The harness builds the same synthetic totals fixture twice, warms each version four times and alternates their timing order for twelve measured rounds. It compares all 25,000 results to a JavaScript reference after each timed call. It then samples 45 separate calls per version with the Node CPU profiler. The JSON self-sample counts group leaf frames by function name and generated module. Inlining and garbage collection affect attribution. Use elapsed timings for performance comparisons and the sample distribution to guide investigation.

Flat records of Int, Text and Bool use a field plan computed once per wrapper. The fast path checks the exact shape and own data properties, converts safe integer inputs, validates text and copies each row. Nested and generic values use the general conversion machinery. Default builds keep their original runtime.

Run `node scripts/benchmarks/adapters.mjs` to compare two host implementations in scripts/benchmarks. Both snapshot input, convert records and check every handler before dispatch. The measurement counts nonblank, noncomment adapter lines and bytes, including shared validation in the handwritten adapter. Both exclude the compiler output, benchmark harness and identical business handlers. This measures a single integration using all the checks. Applications already sharing validation across many adapters may save less.

### Nested records and synchronous batch execution

In batch builds the conversion plan also handles concrete nested records and lists with Int, Text and Bool leaves. Plan expansion is bounded to 128 nodes and depth 12. Recursive, generic, larger or unsupported shapes use the normal stack walker for the entire value. Every result remains an owned copy. An input may reuse a subtree, but cannot contain a cycle.

For a single equation with simple bindings and no failures, the batch compiler can emit a direct expression using the same operations as the scalar wrapper. Local values, projections, literals, primitive operators and conditionals are eligible. Calls, user-defined operator implementations, recursion, pattern dispatch and verification retain the ordinary scheduler. Application operations remain outside the synchronous batch API.

Run `node scripts/benchmarks/nested.mjs` to check the synthetic workloads. Append the path to a trusted checkout of 0fcf418 to compare both compilers. The command loads that checkout's code. Run three times in fresh Node processes and pool the twelve measured rounds from each after four warm-ups. Order alternates each round. The JSON reports milliseconds for complete calls including conversion. Equality checks run outside the timed interval. The leaf workload includes validation and arithmetic, so its timings cannot isolate scheduler time alone. The dispatch comparison uses the previous compiler's conversion helper with a handwritten serial loop, the same handler checks and the same immediately resolving callbacks. It excludes network and storage latency.

### Studio application benchmarks

Run `node scripts/benchmarks/studio.mjs` for default and batch timings. For a three-way comparison, append the absolute directory of a trusted local checkout at 7b55be4. This executes the older compiler on the same synthetic source. With that directory supplied, an optional second argument selects `transform`, `search`, `orchestration` or `trace`.

Use three fresh Node processes on an idle machine. Each workload rotates mode order through four warm-ups and twelve timed rounds per process, balancing all six three-mode permutations. Pool the 36 durations per mode and compare medians. Inspect the individual process medians too. Each call includes conversion. Compilation, fixture setup and independent reference checks are outside the timer. The small test runs the same checks without performance thresholds.

* Transform 2,500 nested kits into quotes, including sums and line quantities.
* Search 12,000 tiles in one call per mode, preserving stable sort ties.
* Run 400 serial application requests including duplicates, permanent failures and lost replies. Compare attempts, committed keys and receipts. Both builds use the application API with an in-memory asynchronous host. The timing includes startup and shutdown and excludes real I/O.
* Check 600 traces including missing, reversed, repeated and forbidden events.

Batch builds simplify entry for single equations with plain parameters. The scheduler still owns calls. Closed leaf callbacks can be installed once, and fully concrete constrained function references are resolved lazily per installation. Captured values and polymorphic dictionary lookups remain dynamic. Verification keeps its original instrumentation.

### Gallery collection and text benchmarks

Run `node scripts/benchmarks/gallery.mjs /path/to/trusted-92cae18` three times in fresh Node 24 processes. Use the Studio timing protocol above. Omit the checkout for a two-mode comparison. The optional second argument selects one case. Both benchmark commands execute compiler code from any supplied checkout.

The 12,000-tile workloads cover filtering and projection, integer ranking with ties, and combined search. `repeated` runs four queries with fresh input conversion each time. `prepared` includes preparation and those same four queries within each timed round. Modes without prepare run ordinary calls. The text cases lowercase and normalize 2,500 titles to NFC, then separately measure the full pipeline including scalar indexing and highlighting in the normalized string. The reference uses JavaScript string offsets and independently counts scalars in the prefix.

Run `node scripts/benchmarks/gallery-profile.mjs` separately, then repeat with the trusted baseline directory. Each invocation profiles one batch compiler. After four warm-ups per workload, the Node inspector samples CPU and allocations over twelve calls, including transient objects collected during profiling. Self hits and estimated bytes are grouped by function name. Anonymous and identically named frames can overlap. Sampling and JIT effects limit precision. Use the unprofiled measurements for latency.

Batch builds use stable native sorting only for built-in Int ordering, materializing each key once in source order. Other orders use the existing dictionary-aware merge sort. Scalar indexing and slicing avoid expanding strings into arrays. A prepared list is a private copy held in an export-specific closure. The normal call path still validates remaining inputs and copies outputs.

### Adoption measurements

Use Node 24 on an otherwise idle machine from the repository root. These commands create temporary builds, run only synthetic fixtures and write JSON Lines to the chosen local files.

~~~sh
node scripts/benchmarks/adoption.mjs timing > /tmp/cork-timing.jsonl
node scripts/benchmarks/adoption-report.mjs /tmp/cork-timing.jsonl
node scripts/benchmarks/adoption.mjs scale > /tmp/cork-scale.jsonl
node scripts/benchmarks/adoption-report.mjs /tmp/cork-scale.jsonl
npm run test:performance
~~~

Timing runs the seven Gallery cases in three fresh processes. Within each process, four warm-up rounds precede twelve timed rounds balancing all six permutations of JavaScript, ordinary Cork and batch Cork. The report divides pooled median durations by the JavaScript median. Smaller ratios are better. The handwritten implementation receives trusted inputs, sorts with native stable ordering and produces BigInt keys. Prepared JavaScript queries own shallow copies of flat records with immutable fields. Cork includes its generated boundary validation. All modes check the same independent expected outputs after each call, including warm-ups.

Scale runs a mixed operation on 1,000, 10,000 and 100,000 rows. Each size and mode gets three separate Node processes, each with one warm-up and three timed operations. The four modes are handwritten JavaScript with snapshots, ordinary Cork, batch with fresh conversion and batch with prepared searches. Each operation runs five searches across two overlapping catalogue versions, filters once and ranks once. Snapshot creation is timed. The original catalogue and changed catalogue differ at their first row.

The report pools the nine durations and callback delays for each mode and size. A queued setImmediate waits across the synchronous operation. Its delay includes scheduling noise and excludes the subsequent result comparison. It is a responsiveness probe, not a server latency percentile. Process peak RSS includes Node, generated modules where applicable, fixtures, reference results, warm-up, assertions and garbage collection. Report both the median and maximum of three process high-water marks. Compare within the same machine. The peak cannot identify the retained size of a snapshot.

The [preview assessment](../../scripts/benchmarks/preview-4.md) records the evaluation and adoption limits.

### Local regression thresholds

`npm run test:all` includes `npm run test:performance`. This smaller check uses 3,000 tiles and 600 titles. Three fresh processes each warm up four times then measure six rounds in balanced order. A timing failure requires the ratio of pooled medians to exceed the limit **and** the ratio of process medians to exceed it in at least two of three processes. Any output mismatch, missing sample or invalid duration fails immediately. Negative controls cover outliers and regressions affecting both builds.

| Operation | Batch / default ceiling | Default / JS ceiling | Batch / JS ceiling |
|---|---:|---:|---:|
| Filter | 0.95 | 110 | 60 |
| Sort | 0.75 | 110 | 60 |
| Search | 0.90 | 110 | 60 |
| Four fresh | 0.90 | 110 | 60 |
| Four prepared | 0.75 | 110 | 60 |
| Normalise | 1.25 | 10 | 7 |
| Highlight | 1.15 | 40 | 25 |

The local calibration observed batch/default ratios of 0.22–0.50 for collections and 0.64–0.73 for text. The wider ceilings allow for noisy hosts and shorter runs. JS ceilings guard against large common slowdowns. They are deliberately loose because handwritten JS calls can be very short. These controls cannot establish a user-facing latency budget. The larger memory and delay study stays separate because process peaks depend on the machine and garbage collector.

On failure, retain the ratios and run the complete timing comparison on an idle host with the same Node version, then compare the previous compiler on the same fixtures. Investigate parity failures before interpreting performance. Require a reviewed measurement record and updated negative controls to change budgets. Never regenerate thresholds from the build under test.

### Direct batch pipelines

The batch wrapper can execute a single equation with plain parameters and a checked combination of list filters, List maps, stable integer sorts, lowercase, NFC and a presence check on a text index. Checking presence needs no scalar offset or optional value. The generated code evaluates each sort key once in input order. The wrapper still validates and copies host data. Flat scalar and record lists construct indexed diagnostic paths only on failure.

A direct plan requires resolved prelude operations, concrete supported instances and simple callback expressions. The compiler counts calls and callback frames conservatively. Unsupported expressions, custom functions and insufficient frame budgets retain the scheduler. No change to ordinary output is needed. The same profiler command now also measures normalisation and highlighting. See the [batch assessment](../../scripts/benchmarks/preview-4.md) for measurements and limitations.

### Worker and boundary evaluation

Opt-in builds emit a Node-only [worker companion](../../docs/javascript.md#isolate-repeated-queries-in-a-node-worker). Ordinary modules and browser callers have no dependency on worker threads. Eligible flat record lists with up to 32 scalar fields get a fixed-layout input constructor after exact shape and own data descriptor checks. A direct map creates a new dense array, so results with immutable scalar elements can be checked in place. Other results keep the normal copying path.

The direct expression planner can expand nonrecursive first-order helpers from the current module, including simple optional-value patterns and scalar text operations. Unsupported branches, recursion and insufficient frame budgets retain the scheduler. The same scalar slice and index functions back both paths.

Run `node scripts/benchmarks/responsive.mjs` separately from the other benchmarks. It runs the Gallery mixed operation on the same fixtures, with a new Node process per mode, size and trial. Three processes per cell each warm up once and measure three runs. All outputs match the independent oracle or the command fails. The worker measurement includes startup, encoding stable synthetic data in 1,000-row chunks, message transfer, preparation, result delivery and shutdown. Parsing and validation occur inside the worker. The synchronous path uses the original objects directly.

A 1 ms interval samples the largest gap between callbacks throughout each operation, including the final turn. Report the median of those nine maxima and the worst observation. This captures work after the initial yield that a single queued callback can miss. Elapsed time and callback gaps exclude the reference comparison. Process peak RSS includes the worker, test fixtures and checks. The JSON Lines output retains raw samples.

### Snapshot reuse and paired trials

Run these separately, passing trusted local compiler trees exported from the indicated revisions. The harness imports and executes their build modules.

~~~sh
node scripts/benchmarks/paired.mjs /tmp/5866cf8 /tmp/b92b2c0
node scripts/benchmarks/worker-cost.mjs /tmp/b92b2c0
node scripts/benchmarks/worker-cost.mjs /tmp/b92b2c0 --cold
node scripts/benchmarks/worker-cost.mjs /tmp/b92b2c0 --cold
~~~

Pool the raw samples per mode and size. The first worker run provides three fresh trials for each cell. The two cold repeats bring the cold total to nine. The cold clock starts at dynamic import with fixtures ready and ends after termination. Warm samples time the seven queries on two prepared catalogues after one untimed pass. Each process runs one mode. The 1 ms heartbeat includes the final turn. Peak RSS covers the whole process including fixtures and reference checks. A separate instrumented pass measures launch through module load, host encoding, request transport after readiness, parsing, preparation, execution including packing, response transport to handler entry and shutdown. Host reconstruction counts in elapsed time. Startup overlaps encoding.

Paired normalization and JSON filtering rotate through every order in three fresh processes. Label trials compare two equivalent pipelines on prepared workers with a direct JS reference. Every timed result is checked outside the clock. Keep other CPU-intensive jobs idle during measurement.

### Ordinary inputs, reused workers and a local memory budget

Point these commands at a trusted local C09 compiler tree (8395d85). Each command builds in a temporary directory, runs synthetic data in fresh Node processes and checks every output. Run them sequentially on an idle host.

~~~sh
node scripts/benchmarks/objects.mjs /tmp/cork-c09
node scripts/benchmarks/worker-cost.mjs /tmp/cork-c09 --steady
node scripts/benchmarks/memory.mjs /tmp/cork-c09
~~~

The object trial balances all six orders across six processes. Each implementation filters the same 12,000 ordinary records for six warm-ups and 24 timed rounds. Profile allocations separately with `gallery-profile.mjs`.

The steady trial rotates modes across six processes per mode. Each warms once then runs 24 seven-query operations over two 10,000-row catalogues without restarting the worker. Use the raw samples to pool repeated runs. Report median duration and p50, nearest-rank p95 and maximum of the largest 1 ms heartbeat gap per operation. Include the final turn. Setup and shutdown are outside steady timings. RSS includes both.

The memory trial is local and opt-in. Allow ample headroom for the deliberately unbounded baselines. It measures process high-water RSS including fixture generation, JSON, worker, output and reference checks. It fails if any of three partitioned candidate runs exceeds 256 MiB. This is a measurement after execution, not a hard allocation limit. It does not configure the machine, launch a service or run in CI.

### Reproduce the C11 review on Linux

Use Node 24.19.0 and trusted local source trees. Set C10 to an absolute path for 1a8365d and C07 to one for 5866cf8. Use a fresh results directory outside the repository. Compiler comparisons load executable modules from these trees. The following example matches the two CPU sets on the measurement host. Choose available logical cores on a different host and record the topology. Affinity is inherited by Node subprocesses and threads. It does not reserve the CPUs or control other tenants.

~~~sh
set -eu
mkdir "$RESULTS"
for tree in "$C10" "$PWD"; do
  for mode in timing scale; do
    file="$RESULTS/$(basename "$tree")-$mode.jsonl"
    (cd "$tree" && taskset -c 2,3 node scripts/benchmarks/adoption.mjs "$mode") > "$file"
    node scripts/benchmarks/adoption-report.mjs "$file"
  done
done
~~~

Run the complementary lane on CPUs 0 and 1. Keep each lane sequential. The two lanes can overlap. Use distinct checkout basenames. Repeat the short worker trial independently if the proposed p95 review trigger fires.

~~~sh
set -eu
trial() {
  output=$1
  script=$2
  shift 2
  taskset -c 0,1 node "scripts/benchmarks/$script.mjs" "$@" > "$RESULTS/$output.jsonl"
}
trial ranks ranks "$C10"
trial objects objects "$C10"
trial adapters adapters
trial profile profile "$C10"
trial allocations gallery-profile
for i in 1 2 3; do
  for job in batch nested studio; do trial "$job-$i" "$job" "$C10"; done
done
trial paired paired "$C07" "$C10"
trial tails worker-cost "$C10" --tails
trial steady worker-cost "$C10" --steady
trial workers worker-cost "$C10"
trial checkpoints memory "$C10" --profile
trial memory memory "$C10"
trial responsive responsive
trial compare adoption compare "$C10"
trial steady-repeat worker-cost "$C10" --steady
trial memory-repeat-2 memory "$C10"
trial memory-repeat-3 memory "$C10"
~~~

In the historical paired harness the second checkout is labelled c08 and the working tree c09. Record the actual revisions with the output. The ranking harness prevalidates records, exercises three distinct key counts at each size and balances six orders after three warm-ups. Pool six samples from each of three fresh processes. The tails option rotates 21 processes per size and mode, one cold or three warm measurements each. Gap p95 uses nearest rank on per-operation maxima. High-water memory checkpoints are cumulative, include both threads and cannot attribute allocations to individual objects. Use separate uninstrumented trials for elapsed time.

Use the compare run for matched timings. Each of six fresh processes runs JS and both batch compilers on identical inputs. The three execution slots rotate and reverse through all six orders over 12 timed rounds after four warm-ups. Pool each label’s `times.js`, `times.previous` and `times.batch` separately. Unlike the independent timing and scale runs, this controls for much of the host drift between compilers.

For the independent load-order check, stop other benchmark jobs and run the following in the same shell. The second compare argument changes import order only. Pool all 12 processes for the isolated result. Report the final worker repetition separately from the first two sustained trials.

~~~sh
trial isolated-reverse adoption compare "$C10" reverse
trial isolated-forward adoption compare "$C10" forward
trial isolated-steady worker-cost "$C10" --steady
~~~

For a same-compiler control, make two temporary copies of the C10 checkout. Copy only the candidate’s `adoption.mjs` and `adoption-worker.mjs` benchmark drivers into both copies. From one copy run `taskset -c 0,1 node scripts/benchmarks/adoption.mjs compare /absolute/path/to/other-copy`. Both output directories now use C10. Treat any difference as measurement variability.

### Confirm a fresh-search signal

Use trusted local compiler trees and Node 24. Run one job at a time on the same pair of available cores, with no competing benchmark jobs. The commands below use the CPU affinity of the C12 study. Keep each JSON Lines file in a new private results directory outside the repository. Record the compiler commits alongside the files. Each line contains synthetic data only. The first line identifies the generated runtimes by Git blob ID.

~~~sh
taskset -c 2,3 node scripts/benchmarks/reliability.mjs "$C10" "$C11" > "$RESULTS/history.jsonl"
taskset -c 2,3 node scripts/benchmarks/reliability.mjs "$C10" "$C11" --components > "$RESULTS/components.jsonl"
taskset -c 2,3 node scripts/benchmarks/gallery-profile.mjs "$C10" > "$RESULTS/profile-before.json"
taskset -c 2,3 node scripts/benchmarks/gallery-profile.mjs "$C11" > "$RESULTS/profile-after.json"
taskset -c 2,3 node scripts/benchmarks/reliability.mjs "$C11" . > "$RESULTS/candidate.jsonl"
~~~

The regular command always runs two independent blocks. Each interleaves four fresh candidate comparisons and four same-compiler controls. The control builds use the baseline twice in block one and the candidate twice in block two. Import order reverses in half the processes. JS and both Cork slots rotate through all six timing orders twice after four warm-ups. Every result is checked against an independent oracle. Snapshot timing stops before executing the validation query. Query-only timing excludes preparation. Retain the per-call samples, process medians and control results.

A block signals when the pooled candidate/baseline ratio exceeds both 1.05 and the control ratio in either direction, and at least three of four process ratios exceed the same limit. Both blocks must signal to classify a regression as confirmed and exit nonzero. A pooled increase above 5% in either block without confirmation is inconclusive. This screening rule does not establish significance or replace the seven performance gates. Investigate inconclusive signals before adoption.

The optional component probes are specific to C10 and C11. Each runs in both import orders. They substitute the C11 generated module on the C10 runtime, restore the C10 rank function in C11, pad the C10 runtime to the candidate length and separately disable the V8 JIT. Temporary substitutions never enter a build. These probes are diagnostic and cannot establish causation from a single pair.

For ingestion, repeat the following uninstrumented trial three times in fresh processes, retaining separate outputs. Run an additional trial with `--profile` for cumulative memory checkpoints.

~~~sh
taskset -c 2,3 node scripts/benchmarks/memory.mjs "$C11" --ingest
~~~

Compare global page ingestion against the whole-list query and compare independent chunks against the previous iterator. The existing partition budget check still runs. Keep the high-water mark for global queries separate from that check.

### Sustained callback attribution and global memory budget

Use trusted local C11 and C12 archives, an empty local results directory and CPUs available on the test host. Keep each block separate. Run the same commands with C11 and C12 in place of C12 and the working tree to investigate the earlier change.

~~~sh
for i in 1 2; do
  taskset -c 2,3 node scripts/benchmarks/worker-cost.mjs "$C12" --attribute . > "$RESULTS/worker-$i.jsonl"
done
taskset -c 2 node scripts/benchmarks/worker-cost.mjs "$C12" --attribute . > "$RESULTS/shared.jsonl"
for i in 1 2 3; do
  taskset -c 2,3 node scripts/benchmarks/memory.mjs "$C12" --ingest --global-budget > "$RESULTS/memory-$i.json"
done
taskset -c 2,3 node scripts/benchmarks/memory.mjs "$C12" --ingest --global-budget --profile > "$RESULTS/stages.json"
taskset -c 2,3 node scripts/benchmarks/reliability.mjs "$C12" . > "$RESULTS/search.jsonl"
~~~

The steady worker harness runs six fresh processes per arm, reversing launch order in each pair and rotating between pairs. Each process warms up once, then checks every result of 24 passes of seven queries against the same oracle. Report p50, p95, p99 and maximum of the **largest** 1 ms heartbeat gap in each pass, median pass time and maximum process RSS including the worker. Compare the candidate with its identical copy, baseline, previous worker only, previous runtime only, a 4 KiB source offset, structured cloning instead of packed transfer, and direct JS. Use only builds sharing the steady API for the substitutions.

The separate probe timestamps send, receipt, execution including packing, response delivery and host reconstruction. Worker GC durations are observer deltas delivered asynchronously. Host GC overlap counts indicate coincidence with the largest gaps at or above p95. Neither attributes a stall solely to GC. Restricting both threads to one CPU tests scheduling sensitivity. Probes and substitutions apply only to temporary benchmark builds.

The additional global budget gate needs a C12 or later baseline. It checks the maximum RSS of the current single global query prepared from pages, separately from independent partitions. The unpaged comparison remains uncapped. No result or memory samples are dropped.

### C14 pressure and scheduling checks

From the repository root, set `C13` to a trusted C13 checkout and `RESULTS` to an empty local directory. Run the [global memory and sustained worker procedure](#sustained-callback-attribution-and-global-memory-budget) with C13 as baseline. Run worker blocks alone, with both threads eligible for CPUs 2 and 3. Add two baseline-only blocks and the following independent checks.

~~~sh
for i in 1 2; do
  taskset -c 2,3 node scripts/benchmarks/worker-cost.mjs "$C13" --attribute "$C13" > "$RESULTS/same-$i.jsonl"
done
taskset -c 2,3 node scripts/benchmarks/volumes.mjs "$C13" > "$RESULTS/volumes.jsonl"
taskset -c 2,3 node scripts/benchmarks/gallery-profile.mjs "$C13" > "$RESULTS/before.json"
taskset -c 2,3 node scripts/benchmarks/gallery-profile.mjs > "$RESULTS/after.json"
taskset -c 2,3 node scripts/benchmarks/reliability.mjs "$C13" . > "$RESULTS/queries.jsonl"
~~~

The Linux probe reads per-thread CPU time, runnable wait and slice counts from `/proc/thread-self/schedstat` when available. Compare median host wait over all passes with the passes whose maximum heartbeat gap reaches each block's p95. Wait covers the whole pass. It cannot locate a specific stall. GC overlap uses the heartbeat interval itself. Keep probe samples separate from ordinary timing.

Volumes uses 128-row pages, one global query and three fresh rotated processes per arm. Every output is checked against an independent ordered ID list. Compare maximum RSS including worker cleanup and median elapsed time. The additional fixtures are observations. Keep both original Archive memory checks active.

For an existing giant input, add `--transfer` to the memory command to include the optional paged transfer alongside the original whole message. Both receive the same complete encoded string. The transfer arm pays for tentative cuts and validation. It cannot provide the space bounds of a lazy producer.

~~~sh
taskset -c 2,3 node scripts/benchmarks/memory.mjs "$C13" --ingest --global-budget --transfer
~~~

For confirmation repeat the same number of blocks with `--reverse` appended to reverse the starting order of the arms. Preserve both sets of results, including the RSS maximum in each. Timing comparisons under differing machine load are provisional.

### Confirm worker and Archive signals

Run the following on an otherwise idle machine with a trusted C14 tree in `C14`, local `RESULTS` directory and the appropriate processor IDs for the machine. Keep each output separately. Retain the C14 Archive budget checks, seven performance gates and search reliability checks.

~~~sh
taskset -c 2,3 node scripts/benchmarks/confirm.mjs "$C14" > "$RESULTS/confirm.jsonl"
for i in 1 2; do
  taskset -c 2,3 node scripts/benchmarks/worker-cost.mjs "$C14" --attribute . > "$RESULTS/interval-$i.jsonl"
done
taskset -c 2,3 node scripts/benchmarks/transfers.mjs > "$RESULTS/transfers.jsonl"
taskset -c 2,3 node scripts/benchmarks/volumes.mjs "$C14" --profile > "$RESULTS/stages.jsonl"
~~~

The confirmation command always runs two independent blocks with new processes and fresh output directories. Each cycles all six orders of baseline, candidate and a byte copy of the baseline in block one or candidate in block two. Each Archive arm checks one complete result per process. Each steady worker process checks 24 measured passes after warmup. Rows include all measured passes and process peaks.

Compare pooled median time, maximum RSS and worker p95 of per-pass largest gaps. The limit is the larger of 1.10 and the same-build ratio in either direction. A block signals only when the pooled ratio and at least four of six paired process ratios exceed the limit. Both blocks must signal to confirm and return a nonzero exit. An increase above 10% in either block without confirmation is inconclusive. The 256 MiB budget for either candidate Archive path is absolute and also applies to the candidate copy. Preserve the raw measurements even on failure. This screening protocol cannot establish causation.

On Linux the diagnostic worker arm samples thread scheduling counters at each heartbeat. The `interval` field on a pass describes the largest gap, while `host` covers the whole pass. Counter reads slightly perturb timing and can extend past a heartbeat boundary. Missing counters mean unavailable data. Compare GC overlap separately. Use uninstrumented arms for adoption timing.

The transfer diagnostic varies only the temporary worker's page target on the same giant JSON input. Targets are UTF-16 code units. The six rotated and reversed runs per target retain exact-result assertions. Volume profiling adds cumulative process peaks after preparation, delivery and release. A high-water mark cannot measure memory freed on release.

Append `--whole-inputs` to the confirmation command to include both whole-message and optional paged transfer from the same giant JSON string. These arms receive the same paired timing and peak regression checks. They remain outside the absolute 256 MiB budget for lazy global and partitioned ingestion.

### Compare single-record ingestion and worker contention

Use a trusted C15 or newer checkout and fresh output files. On Linux first run attribution alone on CPUs 2 and 3. Then pin both threads to CPU 2 for the single-core control and contention trial. The latter adds a local child on that CPU that alternates five milliseconds of computation with a five millisecond timer. Its actual duty cycle depends on scheduling. The child exits when the controller disconnects. No external traffic or input is involved.

~~~sh
taskset -c 2,3 node scripts/benchmarks/worker-cost.mjs "$BASE" --attribute . > "$RESULTS/isolated.jsonl"
taskset -c 2 node scripts/benchmarks/worker-cost.mjs "$BASE" --attribute . > "$RESULTS/single.jsonl"
taskset -c 2 node scripts/benchmarks/contention.mjs "$BASE" > "$RESULTS/busy.jsonl"
taskset -c 2,3 node scripts/benchmarks/memory.mjs "$BASE" --ingest --global-budget --transfer --rows > "$RESULTS/forward.json"
taskset -c 2,3 node scripts/benchmarks/memory.mjs "$BASE" --ingest --global-budget --transfer --rows --reverse > "$RESULTS/reverse.json"
~~~

The row producer encodes the same Archive values independently, with a preflight equality check against the page producer. Each child checks the complete ordered IDs. Both existing budget assertions remain active and the additional row arm also enforces 256 MiB. Compare elapsed medians and the maximum process RSS over both directions.
For C15 comparisons only, the previous-runtime substitution copies the missing batchFilterField helper from the candidate into the temporary runtime. All shared runtime operations in that arm are still from C15. The paired baseline and candidate are unmodified.

### Ranking across the grouping limit

Run `taskset -c 2,3 node scripts/benchmarks/ranks.mjs "$BASE"` twice on an idle host and retain each JSON output. Each run uses four fresh processes with reversed import order in two, three warmups and six balanced measured calls per slot. The timed operation ranks an existing prepared list and returns IDs. JS sorts its existing array by rank and converts keys to BigInt. The independent oracle orders matching ranks by original index. Compare 10,000 and 100,000 rows at 43, 256, 257, 1,024 and all-distinct ranks. Include repeated ties across the adaptive cutoff and wide signed integer checks in the compiler suite.

The bucket limit is bounded between 256 and 4,096 and otherwise grows by one per 32 rows. Beyond the limit, computed keys are reused and stable ordering uses a typed array of source indices. Only fresh integer ranking results immediately consumed by a map can be reused. The mapper still runs after key evaluation and sorting. Captured lists and prepared inputs remain independent.

### Confirm record stream behaviour

Use a C16 or newer baseline for record streams. Run the existing confirmation command with `--records` to include a synchronous generator of individual JSON strings and an asynchronous generator over the same records. The asynchronous fixture adds promise handling without network or disk delay. All global, chunked and single-record candidate runs, including candidate copies, must stay within 256 MiB.

~~~sh
taskset -c 2,3 node scripts/benchmarks/confirm.mjs "$BASE" --records > "$RESULTS/records.jsonl"
node --test --test-isolation=none lang/compiler/worker.test.mjs
~~~

The cancellation test stalls the 129th pull and returns a never-settling cleanup promise. It checks rejection on abort and close, observes late rejection, checks listener removal and verifies that the surviving worker can prepare another snapshot. A separate invalid stream checks that a shape error takes precedence over a later syntax error.

### Host record and producer costs

Use the same Node build and CPU affinity throughout. With a trusted baseline in `$BASE`, run these separately and keep the raw output private.

~~~sh
node scripts/benchmarks/records.mjs "$BASE"
node scripts/benchmarks/gallery-profile.mjs "$BASE" --records
node scripts/benchmarks/gallery-profile.mjs . --records
node scripts/benchmarks/producers.mjs "$BASE"
~~~

The record harness rotates and reverses the order of baseline, candidate and candidate copy in fresh processes. Pool five measurements after two warm-ups per process. Each converts 25,000 three-field synthetic items. Field-only checks assume trusted objects and exclude copying. The JavaScript mapper also assumes trusted objects. Scalar and bulk Cork conversions enforce the host boundary. Compare every full result with the independently converted array. Profile the bulk path separately with CPU sampling and transient allocation sampling over twelve calls. Repeat in reverse order. Estimated allocation volume differs from peak RSS.

Producer measurements cover synchronous, asynchronous and timer-delayed record sources over a reused worker. The separate instrumentation run counts promises, listeners and transfer groups. Use the independent Archive confirmation for the end-to-end memory decision.

### Confirm stress results

Run `taskset -c 2,3 node scripts/benchmarks/confirm.mjs "$BASE" --stress` separately from `--records` and the ordinary Volumes comparison against JavaScript. Retain the JSON lines privately. Each of two independent builds runs all six orders for baseline, candidate and a byte-identical copy. The copy switches from baseline to candidate for the second block. The independent identifier oracle covers Unicode, negative search, large delivery and globally stable ties. A candidate or candidate-copy peak above 256 MiB fails regardless of the median or timing classification. The same confirmation rule as Archive applies to elapsed time and peak RSS.

### Projection window study

Run `node scripts/benchmarks/windows.mjs .` on a pinned CPU pair with Node 24. Repeat independently. Each of twelve alternating and rotated orders runs fresh processes for JavaScript, single-record ingestion, global pages and independent chunks of 16, 64 or 256 records. The same worker handles progressively wider requests. Peak RSS is the cumulative process high-water mark including earlier requests. Timing includes lazy production, serialization, validation, matching, delivery and release, excluding worker startup. JS reads serialized pages of 64 records on the main thread. Each result must match independently predicted identifiers.

The final workload uses an empty label with a short fallback and wide Unicode content. Compare page sizes within this fixture. Do not infer a production memory limit, use a per-page rank as a global rank or replace the existing Archive and Volumes gates with these observations.

### Reading worker callback tails

The diagnostic arm of `worker-cost.mjs BASE --attribute .` and `contention.mjs BASE` retains five timestamps per sequential message. They mark host send, worker receive, worker completion, host delivery and host reconstruction completion. For each query iteration, `overlap` clips these stages to the largest observed heartbeat gap. Uncovered time can include host work outside messages. Scheduling wait and GC can overlap the stages and each other. Do not add them together. These timestamps are diagnostic only. Use the uninstrumented arms for performance comparisons and retain the whole distribution including identical-build controls. The steady fixture prepares snapshots before timing and makes no record-source pulls during timed queries.

### Separate preparation from result delivery

Run `taskset -c 2,3 node scripts/benchmarks/delivery.mjs .` twice on an idle host. Use a valid local CPU pair. The diagnostic generates temporary Volumes modules and records no application data. It requires the current instrumentation sites and fails when the source layout no longer matches them. `worker-probes.test.mjs` applies these sites and those of `worker-cost.mjs` to a fresh build. Six fresh processes for each of 32, 128 and 512 rows per page rotate and reverse the order. The original 128-row gate and its oracle remain in force. Each diagnostic also compares all identifiers to that oracle.

- `prepare` includes producing the page, serializing it, posting, parsing, validating and appending, and waiting for acknowledgement. It can overlap worker startup.
- `toWorker` measures wall time from the start of posting to worker receipt. `post` measures the synchronous call. The intervals overlap. `validate` includes appending and message handling outside JSON parsing. `ack` includes scheduling delay on return.
- `run` covers the query and its result. `query` includes argument decoding, `pack` covers the typed transfer decision, `delivery` ends at host receipt, and `reconstruct` includes conversion back into an ordinary array.
- `cleanup` covers release and shutdown. Memory marks are cumulative process high-water RSS through preparation, delivery and release. They cannot establish live retention after release.

All stage values are elapsed milliseconds. They include scheduling and GC. Do not sum overlapping stages or compare instrumented times directly to uninstrumented gates. Keep both runs privately.

Repeat with `node scripts/benchmarks/delivery.mjs . --control` on the same cores. It uses unmodified generated workers with the same page sizes and oracle. The `within256MiB` field reports the absolute budget for each supplemental observation. A single overrun disqualifies that configuration from a 256 MiB recommendation, even if a later repeat fits. The command records every size for comparison. The existing `--stress` gate continues to enforce its original 128-row fixture independently.
