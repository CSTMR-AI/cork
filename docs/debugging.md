# Debug a Cork program

Start with the first place the result differs from what you expected. For a checker error, inspect the signature. For a wrong value, isolate the smallest input. For an unexpected side effect, record the calls. For a crash, inspect the host error and its cause.

Use Node.js 24 and [put `cork` on your path](getting-started.md#install-in-an-application). Save each example in its own file in a scratch directory.

## Inspect values in Cork

Save `Inspect.crk`. Keep `totals` pure and add logging to the caller. `Console.print` takes text and requires `Console`. `show` renders the list for inspection.

~~~crk
module Inspect export (main, totals)

totals : () -> List(Int)
totals() = [0, 250, 500]

main : () -> Int needs Console
main() = do
  values = totals()
  Console.print("charges = " <> show(values))
  sum(values)
end
~~~

~~~sh
cork check Inspect.crk --suggest --json
cork run Inspect.crk
~~~

Look for `"ok": true`, then `charges = [0, 250, 500]` and the result `750`. Remove `needs Console` temporarily to see the checker identify the missing requirement. Restore it before continuing.

In an [editor](tooling.md#connect-your-editor), inspect diagnostics on the unsaved buffer and hover over the call for its signature. If the CLI disagrees, save your imports, check the compiler pin and run `cork check` from the manifest directory to include other callers.

## Inspect values in the host

Save `inspect.mjs` beside `Inspect.crk`.

~~~js
import { totals } from './out/Inspect.js'

console.dir(totals())
~~~

~~~sh
cork build Inspect.crk
node inspect.mjs
~~~

Expect `[ 0n, 250n, 500n ]`. The trailing `n` shows that Node received bigints. Use `console.dir` to inspect values before converting them for display. For an application method, inspect the awaited result's `tag` and `args` before calling `unwrap`. See [return values](javascript.md#interpret-the-return-value).

## Read a defect and its stack

Try a deliberately tiny frame budget.

~~~sh
cork run Inspect.crk --max-frames 1
~~~

Expect `language frame limit exceeded` and exit status 2. The call to `totals` needs another frame while `main` waits for its result. Check non-tail recursion and base cases if this happens with ordinary limits. An uncaught typed failure from `cork run` exits with status 1.

To see the same fault in the host, save `fault.mjs`.

~~~js
import { start } from './out/Inspect.js'
import { real_console, withApp } from './out/crk_runtime.js'

try {
  await withApp(start({ Console: real_console }, { maxFrames: 1 }), app => app.main())
} catch (error) {
  console.error(error.stack)
  console.error(error.cause)
}
~~~

~~~sh
node fault.mjs
cork build Inspect.crk --source-map
node --enable-source-maps fault.mjs
~~~

Both runs catch a `CrkDefect` with a `FrameLimit` cause. Here the stack shows `crk_runtime.js` and `fault.mjs` even with maps enabled. By default Node sees JavaScript locations. The optional inline maps cover executable code in generated modules. They omit the runtime and declarations. The scheduler stores suspended callers separately, so a stack can omit Cork callers altogether.

For a breakpoint, keep `Inspect.crk` available, open `inspect.mjs` in a [source-map-aware debugger](../lang/compiler/README.md#debug-generated-javascript) and stop in the equation for `totals`. Rebuild after edits. Omit `--source-map` on release builds to avoid exposing paths.

| Symptom at the JS boundary | Check first |
| --- | --- |
| `TypeError` on a wrapper call | Argument count and shape, including safe integer limits |
| `Err` containing `JsError` or `BadData` | A foreign function threw or rejected, or returned the wrong shape |
| `CrkDefect` from an application call | Inspect `cause` for a missing host callback, a frame limit or a database adapter exception |
| `CrkCancelled` or `CrkStopped` | Look for cancellation or a call after shutdown. Await work inside `withApp`. |

For a failed transaction, inspect [storage and cleanup](guarantees.md#debugging-storage) before retrying.

## Record service calls

Save `Journal.crk`. Replace the printer with a provider that appends each call to a list. A snapshot lets the test check the order and number of calls without sending anything to a printer.

~~~crk
import Trace

service Printer do
  send : Text -> Unit
end

provider recorded : Printer do
  state : List(Text) = []
  send(page) = state.put(append(state.get(), page))
end

print_order : () -> Unit needs Printer
print_order() = do
  Printer.send("proof")
  Printer.send("final")
end

test "print one final copy after the proof" with Printer = recorded do
  print_order()
  pages = snapshot(Printer)
  expect Trace.in_order(pages, ["proof", "final"])
  expect Trace.exactly_once(pages, "final")
end
~~~

~~~sh
cork verify Journal.crk --all --fresh
~~~

Expect **Passed** for the print test. `Trace.in_order` permits intervening events. `Trace.exactly_once` catches a duplicate final copy. Compare the entire list for an exact sequence. Only calls recorded by the provider appear here. [Development feedback](feedback.md) collects study evidence separately.

## Shrink and replay a wrong answer

Save `Charges.crk`. The law asks whether one more paid card adds exactly 250 cents.

~~~crk
charge : Int -> Int
charge(n) = if n <= 1 then 0 else (n - 1) * 250

law "one more paid card costs 250 cents" for n: Int when n >= 1 do
  expect charge(n + 1) == charge(n) + 250
end
~~~

Change only the multiplication to `* 200`. Leave the expected increment alone. Run these commands separately since the first intentionally exits with status 1.

~~~sh
cork verify Charges.crk --seed 7 --cases 100 --json > failure.json
cork replay "$(node -p "require('./failure.json').checks.find(c => c.status === 'Failed').replay")"
~~~

In the failed check in `failure.json`, `original` is `["2n"]` and `smallest` is `["1n"]` on this build. The verifier tried simpler inputs that still failed. The reduced case compares `200` on the left with `250` on the right. Use `location` to jump to the `expect`. See [claim locations and comparison limits](../lang/verify/README.md#locate-a-failed-claim).

Replay reruns the counterexample, including its shrink path, and exits 1 again. It does not replay a recording of external traffic. Use only a trusted token and keep the original paths, compiler, sources and dependencies unchanged. A token can select integration tests. Keep reports private until reviewed.

Restore `* 250`, add a [regression example](testing.md#combine-examples-and-laws) for the first paid card and run the full check.

~~~sh
cork verify Charges.crk --all --fresh
~~~

Expect **Sampled** for the law and **Passed** for the added example.
