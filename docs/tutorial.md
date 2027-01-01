# Ship a card receipt

Build a receipt printer for a card shop. The first card is free and each extra card costs 250 cents. You'll put the arithmetic in one Cork module and the wording in another, then ship a Node program that prints two receipts.

Use Node.js 24 and a POSIX shell. Start at the root of a trusted [checkout](getting-started.md#from-a-checkout) matching these guides. The finished [pricing rule](../examples/tutorial/src/Pricing.crk), [entry module](../examples/tutorial/src/Main.crk) and [host](../examples/tutorial/receipt.mts) are in `examples/tutorial` on `develop`.

## 1. Start in an empty directory

Install the checkout's pinned tools, including TypeScript. Keep this shell open so `cork` and `tsc` stay on your path. The temporary directory is your project.

~~~sh
npm ci --ignore-scripts
export PATH="$PWD/lang:$PWD/node_modules/.bin:$PATH"
cards=$(mktemp -d)
cd "$cards"
cork init .
cork run
~~~

Expect `42` from the starter. Open `crk.json`. It points `main` at `src/Main.crk`, reads modules from `src` and puts builds in `generated`.

## 2. Price the cards

Create `src/Pricing.crk`. The file name matches the module name. Only `charge` is public. Work in whole cents so every answer is an integer.

~~~crk
module Pricing export (charge)

charge : Int -> Int
charge(n) = if n <= 1 then 0 else (n - 1) * 250

test "the first card is free" do
  expect charge(0) == 0
  expect charge(1) == 0
  expect charge(2) == 250
end

law "one more paid card costs 250 cents" for n: Int when n >= 1 do
  expect charge(n + 1) == charge(n) + 250
end
~~~

~~~sh
cork check src/Pricing.crk
~~~

Expect the file to check successfully. The example fixes the transition from free to paid. The law checks the step between consecutive orders once the free card is accounted for. A rule that added a flat fee to every order could pass that law. You need the example too. Neither has run yet.

## 3. Print a total

Replace all of `src/Main.crk` with this second file. Keep `Pricing.crk` beside it so the import resolves. `receipt` accepts a quantity from a caller. The zero-argument `main` gives us one order to run from the command line.

~~~text
module Main export (main, receipt)
import Pricing

receipt : Int -> Text
receipt(n) = "Total: " <> show(Pricing.charge(n)) <> " cents"

main : () -> Text
main() = receipt(3)

test "receipt for three cards" do
  expect main() == "Total: 500 cents"
end
~~~

~~~sh
cork check
cork run
cork verify --all --fresh
~~~

Expect two modules, then `"Total: 500 cents"`. Look for **Passed** beside both named tests and **Sampled** beside the law with 1,000 accepted inputs. The summary includes library checks. If you see a different amount, debug the rule before generating a client.

## 4. Call both exports from TypeScript

~~~sh
cork build
~~~

Expect `Main.js`, `Pricing.js` and `crk_runtime.js` in `generated/`, each with a matching `.d.ts`. Look in `Main.d.ts` for `receipt`. The host can pass a bigint or a safe integer and gets a string back. The wrapper checks numeric inputs at runtime.

Create `receipt.mts` next to `crk.json`. Import the JavaScript file. TypeScript finds the declarations beside it.

~~~ts
import { main, receipt } from './generated/Main.js'

const quantity: bigint = 4n
console.log(main())
console.log(receipt(quantity))
~~~

~~~sh
tsc --strict --target ES2022 --module NodeNext --outDir ship receipt.mts
~~~

Expect no diagnostics and a new `ship/receipt.mjs`. The compiler checks the call but leaves the relative import in place. The host still needs its modules.

## 5. Ship the directory

~~~sh
mkdir -p ship/generated
cp generated/*.js generated/package.json ship/generated/
node ship/receipt.mjs
~~~

Expect `Total: 500 cents` and `Total: 750 cents` on separate lines. Copy `ship/` as a unit to a machine with Node.js 24. Node resolves `./generated/Main.js` relative to `receipt.mjs`. The package marker selects ES modules and the relative imports bring in pricing and the shared runtime.

This program needs no Cork compiler or npm install at runtime. Keep the sources, declarations and `.crk-build.json` inventory in your build workspace. Rebuild and stage a fresh directory after changes. To ship a library with types or put the same receipt on a web page, follow the [deployment recipes](deployment.md).
