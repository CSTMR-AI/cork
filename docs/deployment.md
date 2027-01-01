# Deploy a Cork build

Start with the [card receipt tutorial](tutorial.md). These recipes all call the same synchronous export, `receipt(3n)`. It returns `Total: 500 cents`. You can try each host without changing the Cork files.

## Tested runtimes

| Target | Evidence for this checkout |
| --- | --- |
| Compiler and Node hosts | CI uses Ubuntu (`ubuntu-latest`) and Node.js 24. The npm engine range is `>=24`. Other Node versions and operating systems are untested in CI. |
| Browser | The site and offline playground tests drive Chrome or Chromium via `playwright-core` on Ubuntu. The Vite and React recipes below were also checked in Chrome. |
| Other browsers and runtimes | Firefox, Safari, Bun, Deno and edge runtimes are untested here. Check your bundle and adapters on each target you ship. |

The [roadmap](roadmap.md) distinguishes the released and development lines.

## Prepare a clean build

From the checkout root with [contributor tools](../CONTRIBUTING.md) installed, make a scratch copy. Alternatively, resume in the tutorial directory and run just the last two commands. Keep the same shell for the recipes.

~~~sh
export PATH="$PWD/lang:$PWD/node_modules/.bin:$PATH"
cards=$(mktemp -d)
cp -R examples/tutorial/src examples/tutorial/crk.json "$cards/"
cd "$cards"
cork verify --all --fresh
cork build
~~~

Expect two modules in `generated/` beside `crk_runtime.js`. Preserve relative paths. For a service application, ship any imported adapters too and use the runtime built with those modules. See [host setup and shutdown](javascript.md). Build only [trusted code](security.md#decide-what-to-run).

## Bundle a page with Vite

In the scratch project, create `index.html`.

~~~html
<!doctype html>
<html lang="en">
  <title>Card shop</title>
  <div id="order"></div>
  <script type="module" src='./client.js'></script>
</html>
~~~

Save this as `client.js` beside it.

~~~js
import { receipt } from './generated/Main.js'

document.getElementById('order').textContent = receipt(3n)
~~~

~~~sh
npm init -y
npm install --ignore-scripts --save-dev vite@7.3.8
npx --no-install vite build
npx --no-install vite preview --host 127.0.0.1
~~~

Open the local URL Vite prints. Check for `Total: 500 cents`, then stop preview with Ctrl+C. Ship the contents of `dist/` to a static host at the site root. Vite follows the JavaScript imports and includes the runtime in the build. Repeat `cork build` before bundling changed rules.

## Render the same page with React

Keep the HTML and Vite setup. Replace `client.js` with this component and its mount call. It uses `createElement` so the same file works without JSX configuration.

~~~js
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { receipt } from './generated/Main.js'

function Order({ quantity }) {
  return createElement('p', null, receipt(quantity))
}

createRoot(document.getElementById('order')).render(createElement(Order, { quantity: 3n }))
~~~

~~~sh
npm install --ignore-scripts react@19.3.1 react-dom@19.3.1
npx --no-install vite build
npx --no-install vite preview --host 127.0.0.1
~~~

The receipt now appears in a paragraph. Stop preview and deploy the rebuilt `dist/`. Calling `receipt` during render works because this rule is pure.

## Serve a receipt with Node

Save `server.mjs` at the project root. This small server returns one fixed order on loopback.

~~~js
import { createServer } from 'node:http'
import { receipt } from './generated/Main.js'

const server = createServer((request, response) => {
  response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' })
  response.end(receipt(3n))
})
server.listen(Number(process.env.PORT ?? 8080), '127.0.0.1', () => {
  console.log(`http://127.0.0.1:${server.address().port}/`)
})
~~~

~~~sh
node server.mjs
~~~

Open the printed URL (http://127.0.0.1:8080/ by default) to see the receipt. If the port is busy, set `PORT=0` to let Node pick a free port. Stop with Ctrl+C. Ship `server.mjs` and `generated/` with its JavaScript and `package.json` marker. No Vite or React install is needed for this server.

## Load ES modules from CommonJS

Cork emits ES modules. Keep `generated/package.json` in place even inside a CommonJS package. Save `report.cjs` beside `generated/` and use dynamic import.

~~~js
import('./generated/Main.js').then(({ receipt }) => {
  console.log(receipt(3n))
}).catch(error => {
  console.error(error)
  process.exitCode = 1
})
~~~

~~~sh
node report.cjs
~~~

Expect the same receipt. Loading the module is asynchronous. Once loaded, this function is synchronous.

## Package a library for npm

The compiler itself, `@cstmr-ai/cork`, is not published on the public npm registry for this preview. Use the [versioned archive](getting-started.md#install-in-an-application). The unscoped `cork` package is unrelated.

Your own JS library can ship without the compiler. Stage a separate package so you can keep the compiler's output directory private. Expose only `receipt` through the package entry point. The same re-export works in JavaScript and in the declaration file.

~~~sh
mkdir -p lib/generated
cp generated/*.js generated/*.d.ts generated/package.json lib/generated/
echo "export { receipt } from './generated/Main.js'" > lib/index.js
cp lib/index.js lib/index.d.ts
~~~

Create `lib/package.json`. Use the example name only for this local exercise.

~~~json
{
  "name": "example-card-receipt",
  "version": "1.0.0",
  "type": "module",
  "exports": {
    ".": {
      "types": "./index.d.ts",
      "default": "./index.js"
    }
  },
  "files": ["index.js", "index.d.ts", "generated"]
}
~~~

Pack the library and install it in a fresh consumer.

~~~sh
(cd lib && npm pack --ignore-scripts)
mkdir consumer
cd consumer
npm init -y
npm install --ignore-scripts ../lib/example-card-receipt-1.0.0.tgz
~~~

Create `consumer/check.mts` (now `check.mts` in your working directory).

~~~ts
import { receipt } from 'example-card-receipt'

const line: string = receipt(3n)
console.log(line)
~~~

~~~sh
tsc --strict --target ES2022 --module NodeNext --noEmit check.mts
node check.mts
cd ..
~~~

Expect a clean type check and the receipt. Consumers get the JavaScript, runtime and types, without the Cork source or build inventory. For a release, choose a name you control, set the version, include the appropriate notices, inspect the packed files and retest that exact archive. Publish the reviewed tarball through your normal npm release process. To share the rule with other Cork modules, [share source](sharing.md).
