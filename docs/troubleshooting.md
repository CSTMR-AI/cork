# Troubleshooting

First run `node --version` and `cork --version`. Use Node.js 24. In a checkout, substitute `node lang/cork` for `cork`. In an installed project use `npx --no-install cork` or an npm script.

[Ask your agent to fix a checker error](prompts.md#fix-a-checker-error) or use the steps below.

## The command is missing

Avoid `npm install cork`. That package is unrelated. Use the source checkout or the verified `@cstmr-ai/cork` preview archive.

Check your current directory. A source checkout contains `lang/cork`. An application with the compiler installed contains `node_modules/@cstmr-ai/cork/lang/cork`. Running `node` with either path avoids reliance on shell lookup. A production-only npm install can omit development tools. Run `npm ci --include=dev` during the build.

If npm cannot find a local archive, check that its path matches `package.json` and that the archive was committed or restored in CI. Follow [the installation steps](getting-started.md#install-in-an-application).

## No project or entry point

Run `cork doctor` inside the project. Check `crk.json`, its source directory and its optional `main` setting. A library normally has no `main`. Build it and run its host instead. A named standalone module must export a zero-argument `main`.

## An import cannot be found

Check the module header and filename, including case. Keep one module name per build and avoid multiple headerless files. Imports look beside the importer, along explicit search paths, in project sources and configured paths, then in the bundled library. See [the manifest reference](../lang/README.md#build-a-project).

## A signature omits needs or fails

Read the first diagnostic and inspect the call it points to. Decide whether to remove the call, supply a service, handle the failure or widen the public contract. The last choice affects callers. [Work through the preview example](effects.md) before accepting a generated suggestion.

## Verification reports no new evidence

`--changed` can skip a check. A cache hit reuses previous evidence. `Incomplete` can mean a law rejected too many inputs. Run `cork verify --all --fresh --json` and inspect the reason, the accepted count and the selected tests. See [verification](testing.md).

## Generated files are stale

Run `cork build --check` in a trusted project. If files are out of date, review the proposed changes and rebuild. Keep a separate output directory. If someone edited a generated file, save that work elsewhere before choosing how to reconcile it. A fresh directory can help you compare outputs without overwriting changes.

## A host call fails

Inspect `cork interop`, the generated `.d.ts` and the value passed to the callback. A missing value, a rejected promise and a malformed record have different meanings. Check that all outstanding callbacks settle on cancellation. [Review the host boundary](javascript.md).

## The browser example will not run

Use a modern browser with JavaScript, module workers and Blob URLs enabled. If your browser blocks local files, serve the docs with `npm run docs:dev` in a checkout. Keep large projects, foreign adapters and integration tests in the local CLI. Download edits before closing the playground.

## Report something reproducible

Reduce the issue to a small source file. Include the command, expected and actual result, OS, compiler version and Node version. Remove credentials, private data and local paths first. [Contribution guidelines](../CONTRIBUTING.md) explain the checks. Use the [security reporting instructions](../SECURITY.md) for sensitive details.

## A set of pairs has no ordering

`MISSING_PAIR_ORDER` means Cork cannot compare pairs in order. For example, `Set.from_list([("ink", "pen")])` needs `Ord(Pair(Text, Text))`. The two text values each have an order, but the pair has no built-in order.

For membership use `contains(pairs, key)`. For distinct values use `unique(pairs)`. Both use equality on lists and offer no sorted traversal guarantee. For ordered keys define a local key type and implement Ord with a comparison that breaks ties on the second field. Avoid combining arbitrary text with a separator that can also appear in a field.

## A reserved name looks like a block ending

In a parameter list or local binding, `end` and `cleanup` can look like block terminators. Run `cork check FILE --suggest --json` and follow the location. For example, rename `read(end) = end` to `read(end_value) = end_value`. Record fields such as `row.end` remain valid. A genuine extra `end` after an `if` expression should be removed.

## Returning three values

A pair has exactly two elements. To return three values, name the fields. Export the record alongside a public function that returns it.

~~~cork
module Three export (Triple(..), three)

type Triple = { first: Int, second: Int, third: Int }

three : (Int, Int, Int) -> Triple
three(a, b, c) = { first: a, second: b, third: c }
~~~

The three function parameters are valid. A nested pair such as `(a, (b, c))` also works with the return type `(Int, (Int, Int))`.

## Verification reports a duplicate JavaScript export

A public Cork function named `runtime`, `checks` or `definitions` can collide with verification metadata on older compilers. The research checker isolates these names. Test the same source with `cork verify FILE --fresh` and `cork verify FILE --fresh --summary`. Keep the public name and test assertions intact. A genuine duplicate Cork declaration still needs a source fix.
