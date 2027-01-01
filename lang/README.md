# Cork compiler reference

Start with the [human guides](../docs/README.md) or the [project overview](../README.md).

Cork compiles typed modules to JavaScript and TypeScript declarations. The CLI needs Node.js 24 and runs directly from this repository. Start with the [agent guide](SKILL.md), [examples](SAMPLES.md), [library signatures](checker/prelude.crk) or [language specification](SPEC.md).

For a short in-terminal introduction run `./lang/cork learn`. Use `cork examples checkout` to find a sample, `cork explore` to see a project's public API, `cork card Module --json` to [inspect a dependency](../docs/modules.md#read-a-module-card), and `cork check --suggest --json` for [machine-readable repairs](checker/README.md#explore-a-checked-project).

Try the [offline playground](playground/README.md) to edit, type-check and run the greeting card example, or browse all 267 operations in the browser. Its downloadable HTML contains the compiler and examples.

## Find a command

[Agent prompts](../docs/prompts.md) are included with the compiler. Run `cork learn prompts` for the list and `cork learn prompt first` for a task you can paste into an agent.

Use `cork help` for the index. `cork help verify` and `cork verify --help` give the same examples, options and notes. These help queries never initialize an adapter or run the requested command. Try `cork learn verification` to interpret results.

With `--json`, the index contains `commands`. Details for one command appear under `topic`. The `execution` field distinguishes static operations, adapter loading, program execution, mode-dependent watch tasks and stdio servers. A static command such as format can still write when given `--write`. Check the options before applying changes.

## First program

```sh
./lang/cork init /tmp/my-cork-app
./lang/cork check /tmp/my-cork-app
./lang/cork run /tmp/my-cork-app
./lang/cork verify /tmp/my-cork-app --cases 20
./lang/cork build /tmp/my-cork-app
```

The first run prints `42`. A JavaScript client can import `main` from `generated/Main.js` and receives `42n`. Use `npx --no-install cork` or an npm script in an application that has installed this repository as a dependency. Run `cork --help` for the command list.

## Install in an application

Use the [packaged compiler](../docs/getting-started.md#install-in-an-application). From the root of a trusted Cork checkout run `npm pack --ignore-scripts`. Copy the resulting archive into `vendor` in your application and run these commands from the application root.

```sh
npm install --save-dev ./vendor/cstmr-ai-cork-0.2.0-preview.3.tgz
npx --no-install cork --version
npx --no-install cork init demo --template host --agent
npx --no-install cork build demo
node demo/shop.mts
```

Commit the archive, package.json and the lockfile together. A fresh install can use `npm ci --include=dev`. Keep the compiler available during the build. A deployed host can use the generated ESM and runtime files without installing the compiler.

## Start from a working example

| Command | Run from the created directory after `cork build` |
|---|---|
| `cork init app` | `cork run` prints 42 |
| `cork init tags --template library` | `node report.mjs` calls a Cork library from JavaScript |
| `cork init shop --template host` | `node shop.mts` on Node.js 24 supplies a typed callback and overrides it for one call |

Add `--agent` to create a short AGENTS.md with the local development workflow. Init checks for collisions with existing files before writing the starter. It creates `.gitattributes` for [GitHub highlighting](../docs/tooling.md#highlight-cork-on-github) and `.gitignore` for local output. Existing copies of either file stay untouched.

Use `cork --version` to identify the compiler by its source digest and find the active Node.js version. `cork doctor` reports paths, checks the project, lists foreign callbacks and compares output with the last inventory without executing JavaScript. Run `cork build --check` to compare current compiler output with disk. It returns status 1 for stale output. This command can load adapters like a normal build. Use `--json` to read `current`, `pending.write`, `pending.remove` and `pending.inventory`.

## Standard library

Find a function by task with `cork find "round money"` or `cork find "split by whitespace"`. Each match includes its actual signature, a short explanation and a runnable test. Use `cork find Number.to_cents --source` for just the Cork source. See [all the examples](examples/reference).

Run `cork library` to find bundled modules and `cork library Text` for their public signatures. [The library guide](stdlib/README.md) includes a runnable example for counting words, collection behaviour, decimal and calendar rules, and CSV, URL and JSON formats. [Decode API responses](stdlib/README.md#read-a-json-api-response) with exact integers and typed error paths.

## Build a project

Put a `crk.json` in the application root. The [VS Code client](editor/vscode/README.md) includes a [local schema](editor/vscode/crk.schema.json) for completion and validation. For example, the following builds a library of modules under `printer/`.

```json
{
  "version": 1,
  "source": "printer",
  "out": "src/generated",
  "paths": []
}
```

| Field | Meaning |
|---|---|
| `version` | Required, currently 1 |
| `source` | Directory of Cork source files, defaults to `src` |
| `out` | Dedicated generated directory, defaults to `generated` |
| `paths` | Extra import directories in search order |
| `main` | Optional entry file for `cork run`, for example `src/Main.crk` |

All manifest paths resolve from the manifest directory. Each import looks beside its importer, in command-line `--path` directories, the source root then manifest paths and finally the bundled standard library. Source discovery descends into ordinary directories and skips hidden entries, symlinks, node_modules and the output directory. Keep a unique module name and output stem across the build. Only one headerless file can supply the implicit Main module.

Run `cork check`, `cork roundtrip`, `cork build` or `cork verify` from any subdirectory. Use `--project path/to/crk.json` for an explicit manifest or pass a directory. A directory without a manifest uses itself as the source and defaults to an `out` subdirectory. Commands on an explicit `.crk` file use its nearest manifest for import paths and check only the file and its imports. `cork edit` also checks callers in the project. Prefer a project build when multiple entries share an output directory.

The builder discovers all sources and finds entries by following imports. It checks every independent entry and requires identical code for a shared dependency. The output includes one pair of files per module, one shared runtime, a private ES module package marker and a `.crk-build.json` inventory. A user-provided `package.json` with `"type": "module"` is preserved. Keep the inventory alongside generated files. The builder skips unchanged writes and removes only stale files whose content matches its inventory. If you already have a manually generated directory, choose a fresh output directory for the first project build. Keep handwritten code elsewhere.

`cork check` and `cork roundtrip` never load JavaScript adapters. Build, run and verification inspect foreign exports and can run adapter initialization code. Use trusted adapters and keep real external calls inside functions. See [interop](compiler/README.md) and [verification](verify/README.md).

## Edit, check and verify

For coding agents, [connect the read-only MCP server](agent/README.md) with `cork mcp DIR`. It can check drafts against callers before the agent saves any files. Use [coordinated drafts](agent/README.md#check-a-change-across-modules) or `cork check --drafts changes.json --json` to check a signature change and its callers together. Send only [the text that changes](agent/README.md#send-only-the-changing-text) using a unique phrase and the saved revision of each file. An MCP client is optional. The same static tools are available from the CLI.

Connect [the language server](editor/README.md) to VS Code, Neovim or another stdio LSP client for diagnostics in unsaved buffers, navigation and typed suggestions.

* `cork context Module.name` packs source, types, dependencies, callers and related checks into a bounded excerpt. `cork check --stdin FILE` checks a proposed source buffer. Use [`cork edit FILE`](checker/README.md#review-and-apply-one-edit) for revision-checked replacements.
* `cork watch` repeats project checking on save, including suggested repairs. `cork watch build` rebuilds generated files. `cork watch verify --cases 20` runs the fast local selection. Add `--json` for one JSON object per cycle. Stop with Ctrl+C. The watcher polls Cork sources, configured import directories and the manifest. Restart after changing adapters or the compiler.
* `cork format FILE` prints formatted source. `cork format --check` checks a project without changing it. `cork format --write` updates the discovered source files after checking that formatting preserves syntax and comments. Pass a file for a single module.
* `cork verify --changed` type-checks the entire project and selects checks affected since the last successful local selection. An unchanged check appears under `selection.skipped`, outside the executed checks. This is editor feedback. Run `cork verify --all --fresh` for [release evidence](verify/README.md#local-change-selection).

## Connect a JavaScript or TypeScript host

Use `cork build --source-map` for a local [debug build](compiler/README.md#debug-generated-javascript) that maps generated JavaScript locations to Cork source files.

Use `cork interop` to list the generated API and see why an export may be available only in Cork. [The host example](compiler/README.md#application-supplied-callbacks) builds and runs without external accounts. It keeps callbacks in JavaScript, checks their signatures and supplies them to individual calls without global state.

## Develop the compiler

Run `node lang/validate.mjs` to run the release tests, the numbered samples, stock contracts, the guide examples and the [40 end-to-end workflows](evaluation/README.md). Use `node lang/evaluate.mjs --json` for the standalone workflow report. The [implementation decisions](DECISIONS.md) describe tradeoffs and limitations.
