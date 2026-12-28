<p align="center">
  <img src="assets/cork.svg" width="255" alt="A running cork with orange trainers and a passing check">
</p>

<h1 align="center">Cork</h1>
<p align="center"><strong>Unscrew your application.</strong></p>

<p align="center">
  A typed language that compiles to JavaScript.<br>
  Tell callers what a function needs and how it can fail. Cork checks the promise.
</p>

<p align="center">
  <a href="docs/getting-started.md"><strong>Get started</strong></a> ·
  <a href="lang/playground/README.md">Playground</a> ·
  <a href="docs/README.md">Docs</a> ·
  <a href="docs/adoption.md">Use with TypeScript</a> ·
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

## The button said Preview. The printer disagreed.

A customer wants to see a card before buying it. A teammate reuses one line from checkout. Now every preview costs you a sheet of paper.

~~~crk
service Printer do
  print : Text -> Unit
end

preview : Text -> Text
preview(name) = do
  Printer.print(name)
  "Dear " <> name
end
~~~

Cork stops the build. The useful bit of the diagnostic fits on a sticky note.

~~~text
preview omits needs Printer
~~~

`Text -> Text` promises a function that needs no services. Even if the print call is three helpers deep, the requirement has to travel back up the call chain. Adding `needs Printer` would make printing part of the public contract. For a preview, [delete the print call](lang/examples/preview.crk). Save the ink.

The test for `"Dear Ada"` could pass while the printer is humming. **The type catches a mistake the string comparison misses.**

## Try it on your machine

**Developer preview** · Node.js 24 · ISC · Zero npm dependencies to run the compiler

Use the `cork` directory in the preview ZIP or the root of a source checkout. You can skip `npm install`.

~~~sh
node lang/cork init hello
node lang/cork run hello
node lang/cork verify hello --all --fresh
~~~

The first run prints `42`. Open `hello/src/Main.crk`, change `n * 2` to `n * 3` and verify again. The types still fit. The example catches the wrong answer. Change it back and try `node lang/cork build hello`. Open `hello/generated/Main.js` and `Main.d.ts` to see what your application gets.

[Install in an existing project](docs/getting-started.md#install-in-an-application) · [Run the docs locally](#read-the-docs-offline) · [Fix a setup problem](docs/troubleshooting.md)

## What moves into Cork?

Start with a rule you already explain in code review. A free order needs no payment. A card must have a recipient. An expired reservation goes back on the shelf.

| Question in review | What to write | What you learn |
| --- | --- | --- |
| Can this send mail? | [`needs Mail`](docs/effects.md) | Which callers have to provide a mail service |
| What if the address is wrong? | [`fails InvalidAddress`](docs/effects.md#handle-one-failure) | Who recovers and which failures still reach the caller |
| What happens to a new order state? | [A type with alternatives](docs/types.md) | Which matches missed the new case |
| Does a discount ever raise the price? | [A law with generated inputs](docs/testing.md) | A concrete counterexample if the verifier finds one |
| Did a timeout leak a reservation? | [A service and a simulated clock](docs/services.md) | The state after cleanup, without waiting in real time |

Here’s a small rule a reviewer can check by eye. A label with two words should keep both of them.

~~~crk
import Text

label : Text -> Text
label(name) = Text.trim(name)

test "keep the space between names" do
  expect label("  Ada Lovelace  ") == "Ada Lovelace"
end

law "cleaning twice changes nothing" for name: Text do
  expect label(label(name)) == label(name)
end
~~~

Returning the empty string every time would also satisfy that law. Keep the example. The example pins down one answer and the law checks a pattern across many inputs. Cork distinguishes passing examples, sampled laws and exhaustive checks.

## Bring one module to a JavaScript project

Keep your existing UI, database driver and deployment. Try the library starter first.

~~~sh
node lang/cork init tags --template library
node lang/cork build tags
node tags/report.mjs
~~~

The [Cork module](lang/examples/library/Tags.crk) groups words. The [JavaScript client](lang/examples/library/report.mjs) imports the result like any other ES module.

~~~js
import { counts } from './generated/Tags.js'

for (const [word, count] of counts('Tea  pie\nTEA')) console.log(word, String(count))
~~~

~~~text
pie 1
tea 2
~~~

Cork emits ES modules, TypeScript declarations and a shared runtime. `Int` arrives in JavaScript as `bigint`. For I/O, the [TypeScript starter](docs/javascript.md) shows a cancellable callback, typed results and a per-call replacement for tests. The [adoption guide](docs/adoption.md) covers build scripts, deployment and rolling back.

## Keep your editor and your agent

- **In your editor** · [VS Code](lang/editor/vscode/README.md) and [stdio LSP](lang/editor/README.md) provide live diagnostics and navigation. Write `?calculate` where an expression belongs to see the expected type and possible matches.
- **On GitHub** · Commit the `.gitattributes` from `cork init` to [highlight `.crk` files in code review](docs/tooling.md#highlight-cork-on-github).
- **At the terminal** · Run `node lang/cork find "round money"` to get a library operation and a runnable test. Ask `node lang/cork help verify` which checks actually ran.
- **With a coding agent** · `init --agent` writes a short project guide. [Inspect callers, check unsaved changes across modules and get structured repairs](docs/tooling.md) over the CLI or a read-only MCP server.

## Questions worth asking

<details>
<summary><strong>I already use TypeScript. Why add another language?</strong></summary>

TypeScript can model failures with discriminated unions and dependencies with explicit parameters. Cork gives those conventions dedicated syntax and checks them through calls. Try one policy with several failure paths. If your team already gets the same guarantees comfortably, keep that code in TypeScript.

</details>

<details>
<summary><strong>Is this ready to bet the whole application on?</strong></summary>

This is a developer preview. Syntax, libraries and generated interfaces can change. Pin the compiler, generate code in CI and compare old and new results on representative inputs. [Start with something reversible](docs/adoption.md). See [what the checker can guarantee](docs/why-cork.md).

</details>

<details>
<summary><strong>Can the compiler prevent every side effect or prove my app correct?</strong></summary>

No. It checks declared services and failures in Cork. A JavaScript adapter can still do something its author did not describe. Sampled laws can miss a bug. Use focused adapters, tests of the actual boundary and ordinary production safeguards.

</details>

<details>
<summary><strong>Does this replace my framework or require a special runtime on the server?</strong></summary>

Use your usual JavaScript host. Ship the generated directory, runtime and any adapters with your app. The compiler runs at build time. Check your target for modern ES module and BigInt support.

</details>

<details>
<summary><strong>What happened to Crk and crocks?</strong></summary>

Cork began in the language directory of a crocks fork. Existing `.crk` files, `crk.json` manifests and the `crk` command still work. Cork has its own compiler and standard library. [Migration notes](docs/migration.md) · [Origins and attribution](NOTICE.md)

</details>

## Read the docs offline

[The guides](docs/README.md) are plain Markdown. To run the searchable site, browser compiler and library examples from a checkout, use Node.js 24.

~~~sh
npm ci --ignore-scripts
npm run docs:dev
~~~

Open [127.0.0.1:4173](http://127.0.0.1:4173). For a portable copy run `npm run docs:build` and open `dist/index.html`. The [standalone playground](lang/playground/README.md) also fits in a single HTML file.

## Help make a better error message

Found a diagnostic that sent you in circles? A tiny `.crk` file, what you expected and the output of `node lang/cork --version` make a useful first contribution. [Run the tests and find your way around](CONTRIBUTING.md) or [report a security concern privately](SECURITY.md).

[Language specification](lang/SPEC.md) · [Design decisions](lang/DECISIONS.md) · [Changes](CHANGELOG.md) · [ISC license](LICENSE)
