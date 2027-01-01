# Tune a Cork application

Start with one slow user action. Record the input size and expected answer. Measure the built application with its real call pattern, then repeat with a fixed local host to isolate external waits. A CPU profile can explain time spent computing. For time spent waiting, measure elapsed time around the awaited operations too.

## Count the passes and copies

These costs describe the current JavaScript target. Let *n* and *m* count elements and *k* count distinct keys. Assume bounded-size values and constant-time comparisons and callbacks. Large integers, structural equality and text comparisons can cost more. The table covers work **inside** Cork. Passing an entire list through a generated wrapper adds boundary checks and copies even if you only ask for one element.

| Operation | Cost and implementation | What to try |
| --- | --- | --- |
| `at`, `last`, `drop`, matching `[x, ..xs]` | O(1) on lists. A tail holds the original array and an offset. | Walk a list by pattern. A retained suffix can keep a large array alive. |
| `take`, `reverse` | `take` copies the selected prefix. Reversing costs O(n). | Take the part you need before further passes when the order permits it. |
| `length`, `is_empty` on a list | O(n). The prelude counts with `fold` and `is_empty` calls `length`. | Match `[]` for an emptiness test. Move an invariant count out of a loop. |
| `append`, `prepend`, `<>` | Concatenation copies O(n + m) elements. Adding one element at either end costs O(n). | Growing a list one item per fold step costs O(n²). Use `map`, `filter` or `unfold` to build a result. |
| List `map`, `filter`, `fold` | O(n) per pass. The first two build result arrays. A fold carries an accumulator. Iterating a tail can first copy the suffix. | For a total of positive values, test and add in one fold. |
| `contains`, `unique` | Up to O(n) for a search. `unique` searches accumulated values and prepends new ones, O(n²) worst case. | For repeated membership queries consider `Set` if you have `Ord`. `unique` keeps first occurrences, `Set.to_list` gives ascending order. |
| `sort`, `sort_by` | Stable merge sort with O(n log n) comparisons and O(n) temporary space. `sort_by` computes each key once. | For a single minimum use `minimum`. |
| `Dict.get`, `Dict.insert`, `Set.contains`, `Set.insert` | O(log(k + 1)) tree steps for nonempty trees. `Set` wraps a persistent AVL dictionary. Updates rebuild a path and share unaffected subtrees. | Build once for repeated lookups. `Dict.size` and `Set.size` use cached counts. |

Check these details against the [prelude](../lang/checker/prelude.crk), [runtime operations](../lang/compiler/values.mjs), [dictionary](../lang/stdlib/Dict.crk) and [set](../lang/stdlib/Set.crk) when changing pins. The compiler substitutes runtime loops for some prelude equations.

## Reproduce a depth failure

Use Node.js 24 and [put Cork on your path](getting-started.md#install-in-an-application). Save `Totals.crk` in a scratch directory. Both functions sum the integers from 1 through a positive input. `sum_down` must wait for the recursive answer before adding. `accumulate` does the addition first and returns its recursive call directly.

~~~crk
module Totals export (main, accumulate)

sum_down : Int -> Int
sum_down(n) = if n <= 0 then 0 else n + sum_down(n - 1)

accumulate : (Int, Int) -> Int
accumulate(n, total) = if n <= 0 then total else accumulate(n - 1, total + n)

main : () -> Int
main() = sum_down(10000)

test "recursive total" do
  expect main() == 50005000
end

test "tail total" do
  expect accumulate(10000, 0) == 50005000
end
~~~

First run with the default CLI budget of 1,000,000 active language frames. Expect `50005000`.

~~~sh
cork run Totals.crk
~~~

Now lower the limit. The next two commands deliberately exit unsuccessfully. Run each separately.

~~~sh
cork run Totals.crk --max-frames 8
~~~

`run` reports `language frame limit exceeded` and exits 2. A frame limit bypasses `attempt`. It is separate from the typed failures in `fails`.

~~~sh
cork verify Totals.crk --max-frames 8 --all --fresh
~~~

Look for `Incomplete` on “recursive total” and `Passed` on “tail total”. Verification exits 1. Restore the normal budget and check both answers.

~~~sh
cork verify Totals.crk --all --fresh
~~~

The [scheduler](../lang/compiler/scheduler.mjs) tracks depth per task. Entry counts as one frame. A non-tail call adds a frame until it returns. A tail call reuses the caller's depth. A child inherits its parent's logical depth. List folds loop, though the callback can still make deep calls. The generated application accepts `maxFrames` in the options to `start`. Raising the budget can increase memory use. Check termination and input bounds first.

A tail loop can run indefinitely within a small frame budget. A Cork [timeout](services.md) cannot interrupt busy synchronous code. The CLI verifier has a separate host watchdog, `--timeout-ms`, default 30,000 ms for startup and again for each check. Expiry reports `Timed out`. For long-running synchronous work in an application, consider an isolated worker with a host deadline.

## Profile the generated code

Save `profile.mjs` alongside `Totals.crk`. Repeating the work gives the sampler time to observe the hot path. The assertion checks the result even under the small build budget.

~~~js
import assert from 'node:assert/strict'
import { accumulate } from './out/Totals.js'

let result
for (let i = 0; i < 50; i++) result = accumulate(10000n, 0n)
assert.equal(result, 50005000n)
console.log(String(result))
~~~

~~~sh
cork build Totals.crk --max-frames 8
node --cpu-prof --cpu-prof-name=totals.cpuprofile profile.mjs
~~~

Load `totals.cpuprofile` in the Performance panel of Chrome DevTools. In the bottom-up view, compare self time in `crk_runtime.js` with time in `Totals.js`. Inspect callers before attributing runtime cost to a particular rule. A busy boundary may justify sending one batch instead of crossing once per row. Check ordering, failure and cancellation behaviour before combining calls.

Compare elapsed times again without profiling, using the same inputs, compiler, Node version and warm-up. Keep cold startup separate. Run the tests and compare outputs before accepting a speedup. See the [reproducible benchmarks](benchmarks.md) for a worked measurement and [debugging guide](debugging.md) for host stacks.
