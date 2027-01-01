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

Follow the [deployment recipes](deployment.md) to bundle a page, render a React component, serve a result with Node or pack a typed library.

## Roll out or roll back

Choose one import in your host to route to the new implementation. Roll out after comparing results and measuring the path on representative workloads. Keep the old implementation available through the trial. To roll back, restore that import, run the host tests and deploy the previous build. A pure rule avoids synchronizing state between the two implementations.

For code that really needs a service, [supply it from TypeScript](javascript.md). See the [project reference](../lang/README.md#build-a-project) for import paths and output management.
