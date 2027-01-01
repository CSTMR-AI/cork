# Share code between projects

Choose the format by who imports the rule. A Cork caller needs `.crk` source for the checker. A TypeScript caller can install [generated JavaScript and declarations](deployment.md#package-a-library-for-npm) without a Cork toolchain.

Cork has no package manager. Version 1 of [`crk.json`](../lang/README.md#build-a-project) accepts `version`, `source`, `out`, `paths` and `main`. There is no dependency field. Whether to add a package manager is **not yet decided**.

## Vendor a module

Suppose two shops use the same pricing rule. Copy [Pricing.crk](../examples/tutorial/src/Pricing.crk) into `vendor/cards/` in each project. Include its source dependencies if you extend it. Keep the module name, file name, upstream revision and notices with the copy. Commit the sources and review updates as diffs.

Try this in a disposable copy of the finished [tutorial](tutorial.md), from the directory containing `crk.json`. Move the original so there is only one copy. Leave `import Pricing` in [Main.crk](../examples/tutorial/src/Main.crk) alone.

~~~sh
mkdir -p vendor/cards
mv src/Pricing.crk vendor/cards/
cork check --path vendor/cards
cork verify --path vendor/cards --all --fresh
cork build --path vendor/cards
~~~

Expect two modules, both tests passing and the pricing law sampled. `--path` adds a search directory for one invocation. Relative arguments start at the shell's working directory. You can point both projects at a shared checkout this way if you control which revision is present.

## Save the search path

Replace the tutorial's `crk.json` with this manifest. Manifest paths start at the directory containing the manifest.

~~~json
{
  "version": 1,
  "source": "src",
  "out": "generated",
  "main": "src/Main.crk",
  "paths": ["vendor/cards"]
}
~~~

~~~sh
cork explore
cork check
cork verify --all --fresh
cork build
cork run
~~~

Look for `vendor/cards/Pricing.crk` in the module list and `"Total: 500 cents"` at the end. The builder follows the import and emits `Pricing.js` and `Pricing.d.ts` alongside the entry module. A search directory supplies imports. Adding it does not make every file there a project entry.

## Resolve a name collision

For each import, the compiler takes the first matching file in this order.

1. The directory of the file doing the importing, even for an import inside a vendored file.
2. Each `--path` directory in command-line order.
3. The manifest's source directory.
4. Each manifest `paths` directory in list order.
5. The bundled standard library.

For `import Cards.Labels` the file sought is `Cards.crk`. The checker then resolves `Labels` inside it. A local `src/Pricing.crk` beside `Main.crk` would win even over `--path`. Check the file paths with `cork explore` and keep module names unique across a build.

## Share with a JavaScript team

Distribute a package with a public entry point, generated ES modules, their matching runtime and `.d.ts` files. The [worked package](deployment.md#package-a-library-for-npm) exports just `receipt`. JavaScript imports a function, TypeScript also sees its signature, and neither consumer runs the Cork verifier. Run the tests and laws before packing. Keep the source separately for anyone who needs a Cork import.
