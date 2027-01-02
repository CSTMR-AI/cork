# npm recipes

Run these examples from a Cork checkout with Node.js 24. Each recipe pairs a Cork module with a JavaScript host. The [project manifest](../examples/recipes/crk.json) puts generated ES modules, declarations and their shared runtime in `examples/recipes/build/`.

~~~sh
npm ci --ignore-scripts
npm run test:recipes
~~~

The second command verifies a Cork fake, builds nine modules and runs [the Vitest suite](../examples/recipes/recipes.test.mjs). The build includes seven recipe modules plus [Text](../lang/stdlib/Text.crk) and its dependency [List](../lang/stdlib/List.crk). The tests use loopback servers, an in-memory database and temporary keys. They need no accounts. The npm packages are development dependencies of this checkout. Install the ones your own host imports in that application.

After editing Cork, repeat the test command or run `node lang/cork build examples/recipes`. Read the generated `.d.ts` files for the argument and result shapes. For service calls, use the runtime beside the generated module and [stop the application](../lang/compiler/README.md#application-supplied-callbacks) when its work ends.

## Decode a Node request and choose a response

[Greeting.crk](../examples/recipes/src/Greeting.crk) exports a request record and a rule that rejects a blank name. It uses `Text.trim` to remove surrounding whitespace, including nonbreaking spaces (U+00A0), then rejects the name if nothing remains.

[server.mjs](../examples/recipes/server.mjs) limits the body to 8 KiB, decodes UTF-8 and calls the generated `decodeRequest` on the JSON text. A malformed request gets HTTP 400. A well-formed request can still produce `Err(BlankName)`, which the handler maps to 422.

Start the server from a POSIX shell.

~~~sh
APP_NAME=Cards PORT=8080 node examples/recipes/server.mjs
~~~

In another terminal, send a name with extra spaces.

~~~sh
curl -i -H 'Content-Type: application/json' -d '{"name":" Ada "}' http://127.0.0.1:8080/greet
~~~

Try changing just the value of `name` and compare the status and response body. Stop the server with Ctrl+C when you finish.

| JSON value of `name` | HTTP status | Response body |
| --- | --- | --- |
| `" Ada "` | 200 | `Hello, Ada` |
| `" "` | 422 | `Enter a name` |
| `"\u00a0"` | 422 | `Enter a name` |
| `4` | 400 | `Expected a JSON request with a text name` |

## Keep React in sync with a provider

For a pure function you can call during render, see [the React and Vite deployment example](deployment.md#render-the-same-page-with-react). Here the value comes from an asynchronous application call.

~~~sh
node examples/recipes/browser.mjs
~~~

Open http://127.0.0.1:4174/ and click twice. The button goes from Count 0 to Count 2. Reloading creates a fresh application. Stop the server with Ctrl+C.

The [local server](../examples/recipes/browser.mjs) bundles React and React DOM with esbuild. The [HTML page](../examples/recipes/index.html) loads the bundle as a module. The browser imports `./build/Counter.js` and `./build/crk_runtime.js` directly.

[Counter.crk](../examples/recipes/src/Counter.crk) keeps the count in a stateful provider. [counter.mjs](../examples/recipes/counter.mjs) starts one application, reads the initial count and publishes the value returned by each increment. React needs a synchronous snapshot, so the store caches the latest bigint and notifies listeners after the call resolves. [page.mjs](../examples/recipes/page.mjs) connects it with `useSyncExternalStore`. Make all writes through the store so subscribers see every change.

## Call Cork from a component

The [React sample](https://github.com/CSTMR-AI/cork/blob/develop/examples/react/README.md) shows loading, success and a typed failure around an effectful call. Each mounted component starts its own application, and unmounting stops it. That aborts the pending host call.

## Cancel fetch and substitute a fake

[Feed.crk](../examples/recipes/src/Feed.crk) reads through the `Http` service and removes surrounding whitespace from the response with `Text.trim`. Its Cork test uses a fake provider. The network provider delegates to `host:http`. [fetch.mjs](../examples/recipes/fetch.mjs) accepts a fetch implementation and a base origin. Supply your own origin as the second argument to `openFeed`. The default is an example address. The adapter forwards Cork’s final `AbortSignal` and throws on a non-success HTTP status, which becomes `JsError`.

~~~sh
npm run test:recipes -- -t 'fetch'
~~~

The first selected Vitest test reads a real response on loopback. The next substitutes a function that returns a `Response`. The cancellation test waits for the fake to start, then calls `stop()`. The fake records abort and settles on a later turn. The call rejects with `CrkCancelled` and shutdown waits for settlement. Stopping affects all calls on that application.

## Query PostgreSQL beyond a table lookup

[Owned tables](tables.md) support keyed reads and writes. For a report that groups orders by item and keeps groups with more than one row, [Reports.crk](../examples/recipes/src/Reports.crk) defines an `Orders` service. Its `postgres` provider calls a host operation returning `List(Text)`. [postgres.mjs](../examples/recipes/postgres.mjs) binds the region as `$1`, runs `GROUP BY` with `HAVING` and returns the ordered item names.

~~~sh
npm run test:recipes -- -t PostgreSQL
~~~

The test creates an in-memory PostgreSQL database with PGlite, creates and fills the orders table, calls `popular(db, 'east')` and closes the database in a finally block. The result is `['tea']`. The adapter checks for cancellation before the query. It waits for an in-flight query to finish.

## Decode environment settings at startup

[config.mjs](../examples/recipes/config.mjs) selects only `PORT` and `APP_NAME` from the supplied environment. [Settings.crk](../examples/recipes/src/Settings.crk) parses the port, checks the range 1–65535 and applies `Text.trim` to the name. An invalid port or a blank name produces `InvalidConfig`. Otherwise you get a typed `Config` record. The Node server unwraps the result before listening. It converts the checked bigint to a number for Node.

~~~sh
npm run test:recipes -- -t startup
~~~

Try the server command again with `PORT=0`. Startup fails before the server binds.

## Verify a token with jose

[auth.mjs](../examples/recipes/auth.mjs) supplies a verification callback to [Identity.crk](../examples/recipes/src/Identity.crk). The host passes a public key to `jwtVerify`, specifies ES256, issuer and audience, requires expiration and subject claims and checks for a nonblank subject. Cork wraps the returned text in an opaque `User` before calling the greeting function. The constructor stays inside the module. The host callback is trusted to perform verification.

~~~sh
npm run test:recipes -- -t subject
~~~

The test signs a short-lived token with a fresh key pair and checks the greeting. It also checks rejection for a blank subject, a different audience and a different verification key. This example ends at identification. It makes no resource access decision.

## Forward Console output to pino

[Logging.crk](../examples/recipes/src/Logging.crk) calls `Console.print`. [logging.mjs](../examples/recipes/logging.mjs) supplies `real_console` and routes the application’s `print` callback to pino. The test captures the destination and checks the parsed record.

~~~sh
node examples/recipes/logging.mjs
~~~

Look for `"source":"cork"` and `"msg":"Ready"` on one JSON line.

## Check a typed failure with Vitest

Import `test` and `expect` from `vitest` and `greet` from `./build/Greeting.js` beside the [test file](../examples/recipes/recipes.test.mjs). A synchronous function with a declared failure returns a tagged result. Assert the failure tag directly.

~~~js
test('a blank name is a typed failure',()=>{
  for (const name of ['', ' ', '\u00a0'])
    expect(greet({name})).toMatchObject({tag:'Err',args:[{tag:'BlankName'}]})
})
~~~

~~~sh
npm run test:recipes -- -t 'blank name'
~~~

For a command-line host, follow the [M3 to-do walkthrough](examples.md#a-to-do-list-in-cork-and-typescript) and read its [CLI](../examples/m3-todo/cli.mjs) and [runnable demo](../examples/m3-todo/demo.mjs).

~~~sh
node examples/m3-todo/demo.mjs
~~~

The demo removes the second item. The final list contains just `1 [x] Pack lunch`.
