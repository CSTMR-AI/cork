<p align="center">
  <img src="assets/cork.svg" width="255" alt="A running cork with orange trainers and a passing check">
</p>

<h1 align="center">Cork</h1>
<p align="center"><strong>Architecture, checked by the compiler.</strong></p>

<p align="center">
  Cork is a typed language that compiles to JavaScript.<br>
  It is being built so that module boundaries, data ownership and protected decisions<br>
  are part of what a program means, checked by the compiler,<br>
  so AI coding agents and humans cannot quietly turn an application into a kluge.<br>
  Created by <a href="https://github.com/dgroch">Daniel Groch</a> · Backed by <a href="https://github.com/CSTMR-AI">CSTMR</a>
</p>

<p align="center">
  <strong>Developer preview</strong> · <a href="docs/roadmap.md">Roadmap and status</a><br>
  This development build includes the conformance suite, nested modules, owned tables, the to-do proof app,<br>
  currency-typed money, narrow capabilities and <a href="docs/modules.md#read-a-module-card">module cards</a>.
</p>

<p align="center">
  <a href="docs/prompts.md"><strong>Start with an agent</strong></a> ·
  <a href="docs/prompts.md#rewrite-my-application-in-cork">Rewrite my app</a> ·
  <a href="docs/why-cork.md">Why Cork</a> ·
  <a href="docs/getting-started.md">Get started</a> ·
  <a href="lang/playground/README.md">Playground</a> ·
  <a href="docs/README.md">Docs</a> ·
  <a href="docs/syntax.md">Syntax reference</a> ·
  <a href="docs/idioms.md">Cork idioms</a> ·
  <a href="docs/stability.md">Stability Charter</a> ·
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

## Give your agent its first Cork job

Already have an app? [Copy “Rewrite my application in Cork”](docs/prompts.md#rewrite-my-application-in-cork) to move business logic out of the adapters, compare every user journey and keep control of the rollout.

Starting fresh? Open this checkout in your coding agent and paste the prompt below. You’ll need Node.js 24. The npm package named `cork` belongs to another project.

~~~prompt first
Build a greeting-card preview in Cork on Node.js 24. Use the local
Cork checkout or get the released line in a fresh directory with
git clone --branch main https://github.com/CSTMR-AI/cork.git
Skip npm installs. Work from the folder containing lang/cork.

Run node lang/cork learn and node lang/cork init cards --agent.
Use a fresh cards directory. Read cards/AGENTS.md and cards/crk.json.

Replace cards/src/Main.crk with a pure preview : Text -> Text and
main(). Trim outer spaces. Test "  Ada  " → "Dear Ada", "Sam Lee" →
"Dear Sam Lee" and blank input → "Dear friend". Have main() call
preview("  Ada  "). Keep the printer out of it.

Run these commands and show the code, output and any failures.
node lang/cork check cards
node lang/cork run cards
node lang/cork verify cards --all --fresh
node lang/cork build cards
~~~

Look for `"Dear Ada"` and three passing examples. [Compare a working answer](docs/prompts.md#check-the-first-answer) or pick a prompt to [try your own rule](docs/prompts.md#try-a-rule-of-your-own), [bring Cork into an app](docs/prompts.md#bring-cork-into-a-javascript-or-typescript-app), [fix a checker error](docs/prompts.md#fix-a-checker-error) or [review a diff](docs/prompts.md#review-a-change-without-editing).

## Try it on your machine

**Developer preview** · Node.js 24 · ISC · Zero npm dependencies to run the compiler

[Clone the released line](docs/getting-started.md#from-a-checkout) (`main`, 0.1.0-preview.2). This checkout includes unreleased changes for 0.2.0-preview.3. The compiler runs directly from source.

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

## Check a module boundary

Try the [to-do proof app](docs/examples.md) on `develop`. Add a dependency cycle, import a private helper or write to another module’s table. Compare the diagnostics with the strict TypeScript version. For a change that compiles, inspect the [architecture diff and its limits](docs/modules.md#what-to-review-by-hand).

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

On `develop`, run the [to-do app](examples/m3-todo/README.md) to see nested modules and table ownership together. [Compare the same edits in strict TypeScript](examples/m3-todo/COMPARISON.md).

## Keep your editor and your agent

- **In your editor** · [VS Code](lang/editor/vscode/README.md) and [stdio LSP](lang/editor/README.md) provide live diagnostics and navigation. Write `?calculate` where an expression belongs to see the expected type and possible matches.
- **On GitHub** · Commit the `.gitattributes` from `cork init` to [highlight `.crk` files in code review](docs/tooling.md#highlight-cork-on-github).
- **At the terminal** · Run `node lang/cork find "round money"` to get a library operation and a runnable test. Ask `node lang/cork help verify` which checks actually ran.
- **With a coding agent** · Run `node lang/cork learn prompts` to pick a task. `init --agent` writes a short project guide. [Inspect callers, check unsaved changes across modules and get structured repairs](docs/tooling.md) over the CLI or a read-only MCP server.

## Questions worth asking

<details>
<summary><strong>I already use TypeScript. Why add another language?</strong></summary>

TypeScript can model failures with discriminated unions and dependencies with explicit parameters. Cork gives those conventions dedicated syntax and checks them through calls. Try one policy with several failure paths. If your team already gets the same guarantees comfortably, keep that code in TypeScript.

</details>

<details>
<summary><strong>Is this ready to bet the whole application on?</strong></summary>

This is a developer preview. Syntax, libraries and generated interfaces can change. Pin the compiler, generate code in CI and compare old and new results on representative inputs. [Start with something reversible](docs/adoption.md). See [what the checker can guarantee](docs/guarantees.md).

</details>

<details>
<summary><strong>Can the compiler prevent every side effect or prove my app correct?</strong></summary>

No. It checks declared services and failures in Cork. Privacy checks apply to Cork source. On affected compiler revisions, including `fc34e15`, decoding an error payload can bypass opaque record construction rules. Check the [known issues for your pin](docs/guarantees.md#opaque-records). A JavaScript adapter can still do something its author did not describe. Sampled laws can miss a bug. Use focused adapters, tests of the actual boundary and ordinary production safeguards.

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

Open [127.0.0.1:4173](http://127.0.0.1:4173). The web build (`npm run docs:build`) includes Mida analytics and A/B testing on selected pages, even when served locally. For a copy without Mida, use the [portable documentation ZIP](RELEASING.md). The [standalone playground](lang/playground/README.md) also fits in a single HTML file.

## Help make a better error message

Found a diagnostic that sent you in circles? A tiny `.crk` file, what you expected and the output of `node lang/cork --version` make a useful first contribution. [Run the tests and find your way around](CONTRIBUTING.md) or [report a security concern privately](SECURITY.md).

[Language specification](lang/SPEC.md) · [Design decisions](lang/DECISIONS.md) · [Changes](CHANGELOG.md) · [ISC license](LICENSE)
