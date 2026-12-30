# Adopt one rule

Give Cork a small job in a system you already understand. A tag counter makes a good first change. It has inputs you can save, output you can compare and no external work to replay.

[Give your agent the migration prompt](prompts.md#bring-cork-into-a-javascript-or-typescript-app) to compare the two implementations and keep production imports unchanged. For a complete migration, use [Rewrite my application in Cork](prompts.md#rewrite-my-application-in-cork).

## Keep the first change reversible

[Install the compiler](getting-started.md#install-in-an-application) in your application. Run these commands from the directory containing your `package.json`. Choose a fresh directory if `tags` already exists.

~~~sh
npx --no-install cork init tags --template library --agent
npx --no-install cork verify tags --all --fresh
npx --no-install cork build tags
node tags/report.mjs
~~~

The starter prints `pie 1` and `tea 2`. It keeps the source, the generated output and a working JavaScript client next to each other.

~~~text
tags/
  crk.json
  src/Tags.crk
  report.mjs
  generated/
    Tags.js
    Tags.d.ts
    crk_runtime.js
    …
~~~

Read the [source](../lang/examples/library/Tags.crk). `counts` is the only public function. Each pipeline step transforms the text or the collection from the previous step.

~~~crk
module Tags export (counts)
import Text
import Dict

counts : Text -> List((Text, Int))
counts(s) = s
  |> Text.lower()
  |> Text.words()
  |> Dict.frequencies()
  |> Dict.entries()

test "keys are sorted by Unicode scalar value" do
  expect counts("Tea  pie\nTEA") == [("pie", 1), ("tea", 2)]
end
~~~

## Call it from the host

Put the following in `compare.mjs` at the application root. JavaScript gets pairs of text and BigInt. Compare the new result with a known answer before you delegate any requests to it.

~~~js
import assert from 'node:assert/strict'
import { counts } from './tags/generated/Tags.js'

assert.deepEqual(counts('Tea  pie\nTEA'), [['pie', 1n], ['tea', 2n]])
console.log('The counters agree.')
~~~

Run `node compare.mjs`. Replace the fixed answer with fixtures from your current implementation. Include empty strings, repeated words, mixed case and non-ASCII input. Decide which differences are intended. Avoid replaying production writes.

## Wire up the build

Merge these entries into your existing npm scripts. Keep the current frontend or server build, and invoke `npm run cork:build` before the step that imports generated files.

~~~json
{
  "scripts": {
    "cork:check": "cork check tags",
    "cork:test": "cork verify tags --all --fresh",
    "cork:build": "cork build tags",
    "cork:watch": "cork watch build tags"
  }
}
~~~

A typical CI job uses Node.js 24, `npm ci --include=dev`, `npm run cork:check`, `npm run cork:test` and `npm run cork:build`, followed by the host’s tests. When generated files are committed, use `cork build tags --check` **before** regenerating them to detect drift. Build and verification may initialize JavaScript adapters. Treat them like other application code.

## Know what to ship

Keep `tags/generated` dedicated to compiler output. The starter sets `source` and `out` in `crk.json`. Paths resolve from that manifest. A separate directory avoids mixing handwritten code with files the compiler owns.

Ship the generated modules, shared runtime and ES module package marker together, along with any imported adapters. Include the generated declarations for TypeScript consumers. Keep the build inventory at build time. Leave the compiler out of the deployed application if you build beforehand. Inspect any source maps before distribution.

## Roll out or roll back

Choose one import in your host to route to the new implementation. Roll out after comparing results and measuring the path on representative workloads. Keep the old implementation available through the trial. To roll back, restore that import, run the host tests and deploy the previous build. A pure rule avoids synchronizing state between the two implementations.

For code that really needs a service, [supply it from TypeScript](javascript.md). See the [project reference](../lang/README.md#build-a-project) for import paths and output management.

## Evaluate batch mode on a pinned compiler

**Draft for the experimental research build.** See the [review council proposal](../scripts/benchmarks/preview-4.md#review-council-proposal-for-an-opt-in-evaluation) and [generated decision guide](javascript.md#ask-the-generated-function-which-mode-fits). Read the [batch adoption assessment](../scripts/benchmarks/preview-4.md) for measured trade-offs. The compiler you use must support `--batch`. Keep your current compiler pin and ordinary generated files intact. Try the experiment on a separate copy of the project and use the same source, inputs and Node version in both builds.

1. Choose a pure operation with a reference implementation. Save synthetic cases for empty input, duplicates, ties, Unicode boundaries, malformed data and failures. Record the expected values, ordering and failure positions.
2. Build the ordinary copy with `cork build`. In the experimental copy run `cork build --batch` and `cork build --batch --check`. Keep each runtime, module set and declarations together. Run your strict TypeScript and independent behaviour tests against both.
3. For many independent calls, [pass a collection](javascript.md#call-cork-once-for-a-collection) to the generated batch function. Preserve the correspondence between rows and results. Validate the entire input before dispatching effects. Batch mode does not turn a write into an idempotent operation.
4. For repeated searches over a stable list, [prepare a snapshot](javascript.md#reuse-a-validated-list). Account for preparation, replacement and the memory held by overlapping snapshots. Update the closure when the source changes. Discard old closures when their readers finish.
5. Compare complete calls against handwritten JavaScript and ordinary Cork. Check equality outside the timer. Include conversion, warm up, vary execution order and repeat in fresh processes. Record peak memory and the wait for a queued callback as well as median duration. Set a latency and memory budget for your own host before deciding.

### Decide where the work runs

A batch call is synchronous. In a synthetic exercise with 100,000 rows, even prepared searches combined with filtering and ranking blocked the event loop for more than a second. Preparing data avoids repeated validation but still scans the list. A browser interaction or request handler may need a much smaller budget.

For costly global rankings, use a worker and include message transfer in your measurements. Prepare the collection inside the worker. A closure cannot be transferred between workers. For independent rows you can process bounded chunks and yield between them. Check the entire operation again for ordering and failures. Sorting chunks independently changes global ranking unless you merge them correctly.

Keep the existing host path if correctness, memory or responsiveness misses your budget. To reverse the experiment, switch the host back to its ordinary imports, restore the pinned build and runtime together, and rerun the independent checks.
