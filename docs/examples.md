# Examples gallery

Run the commands from the root of this development checkout with Node.js 24. Start with the to-do app to see how modules work together, or [pick a smaller program](#smaller-programs) for one language feature.

## A to-do list in Cork and TypeScript

On `develop`, the M3 example combines [nested modules](modules.md) with [owned tables](tables.md). Open the [walkthrough](https://github.com/CSTMR-AI/cork/blob/fc34e15d537f11b4d8a73a79128e52bb7735c0d2/examples/m3-todo/README.md) and [comparison](https://github.com/CSTMR-AI/cork/blob/fc34e15d537f11b4d8a73a79128e52bb7735c0d2/examples/m3-todo/COMPARISON.md). Offline, both files are in `examples/m3-todo/` as `README.md` and `COMPARISON.md`, including in the npm archive.

~~~sh
node examples/m3-todo/demo.mjs
node lang/cork check examples/m3-todo/cork
node lang/cork verify examples/m3-todo/cork --all --fresh
node lang/cork run examples/m3-todo/cork
~~~

The demo uses a temporary JSON file across CLI invocations. It adds two tasks, completes the first, removes the second and lists `1 [x] Pack lunch`. The last command above runs Cork’s `main` with a fresh simulated store. It returns the surviving task as a record in a list.

Follow `TodoApp.add` to `Todos.Store.add`. A private sibling validates the title. The store updates the ID counter, title, completion flag and removal flag in one transaction. The app reads through published views.

### What the three edits show

The TypeScript library implements the same five operations and uses the same JSON adapter. In the checkout with Git and the [contributor tools](../CONTRIBUTING.md) installed, reproduce the comparisons on temporary copies.

~~~sh
node --test --test-isolation=none --test-name-pattern="seeded fault" examples/m3-todo/m3-todo.test.mjs
npx --no-install tsc --noEmit -p examples/m3-todo/ts-baseline/tsconfig.json
node --test --test-isolation=none examples/m3-todo/ts-baseline/*.test.mjs
~~~

| Edit | Cork checker | Strict TypeScript checker | TypeScript behaviour tests |
| --- | --- | --- | --- |
| Make the store import the app, creating a cycle | Rejects the cycle | Accepts | Pass |
| Import the private title helper from the app | Rejects the import | Accepts | Pass |
| Overwrite the title directly instead of completing the task | Rejects the write | Accepts | Catch the wrong title and completion state |

### When TypeScript is enough

The baseline already distinguishes a branded ID from an ordinary bigint. The Cork app uses plain `Int` IDs. The TypeScript app receives the full adapter, so its direct write has a valid signature. Construct the store elsewhere and pass only its narrow API to remove that access. For a small app, that design, import checks and behaviour tests may cover the risks. The experiment runs no linter.

### Limits of the proof

Neither checker establishes filesystem durability, safe concurrent updates, valid external input or correct policy. JavaScript can still use the raw adapter. A view of the wrong Bool table can type-check. An architecture diff flags the change for review.

Use a regular file for a persistent store. A rename can replace a symlink ([#26](https://github.com/CSTMR-AI/cork/issues/26)). For an incomplete live row, Cork’s `get` returns `None` while the TypeScript version throws ([#27](https://github.com/CSTMR-AI/cork/issues/27)). The walkthrough’s `./tasks.json` can leave an untracked file in the checkout ([#28](https://github.com/CSTMR-AI/cork/issues/28)). Use the demo for a disposable run.

## Smaller programs

~~~sh
node lang/cork run lang/examples/first.crk
node lang/cork verify lang/examples/shop/Orders.crk --all --fresh
~~~

| Try | What to look for |
| --- | --- |
| [First program](../lang/examples/first.crk) and [greeting](../lang/examples/greeting.crk) | Double 21, then trim a name and test it. |
| [Preview](../lang/examples/preview.crk) | A preview that never asks for the printer. |
| [Box](../lang/examples/box.crk) | Implement generic interfaces including Functor and Monad. |
| [Library examples](../lang/examples/reference/) | Find runnable examples by operation with `node lang/cork find "round money"`. |
| [Shopping](../lang/examples/shop/Shopping.crk), [orders](../lang/examples/shop/Orders.crk) and [payment adapter](../lang/examples/shop/StripeAdapter.crk) | Follow a total into checkout. Verify a simulated decline. The foreign adapter needs a separate trusted `stripe.js` to build. |
| [Stock](../lang/examples/stock.crk) and [delivery](../lang/examples/Delivery.crk) | Inspect cleanup after a timeout and the order of events when workers compete. |
| [Library starter](../lang/examples/library/) and [TypeScript host](../lang/examples/host/) | Count words from JavaScript or override a price lookup. |
| [Wire data](../lang/examples/wire/) | Decode long identifiers and decimal prices and locate an invalid field. |
| [Browser to-do list](../lang/examples/todos/) | Keep one application alive across calls with an in-memory provider. This example predates owned tables. |
