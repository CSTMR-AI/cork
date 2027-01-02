# Answer web requests

A shop accepts orders as JSON. For each order it asks a stock service whether the item is available. The client should get a clear status for every outcome, and nothing internal when something breaks.

`HttpServer` describes the request and the reply as plain Cork records. Cork chooses the status. A small adapter connects your function to Node or to a web framework. This feature is on `develop` and is not in any release yet.

To follow along, [install Cork in an application](getting-started.md#install-in-an-application) from an archive made on `develop`, and work in that application. There, `npx --no-install cork` runs the command that this guide calls `cork`.

## Write the handler

Save this as `Shop.crk`. It calls the stock service through the [HTTP client](http.md).

~~~cork host
module Shop export (handle)
import HttpFetch
import HttpClient (
  Http,
  Method(..),
  Request(..),
  Response(..),
  NetworkFailure,
  BadResponse,
  RequestRefused,
  request
)
import HttpServer (Incoming(..), Reply(..), InvalidBody, decode_body)
import Json

error SoldOut

error StockStatus(Int)

handle : Incoming -> Reply needs Http, Clock
handle(incoming) = match (incoming.method, incoming.path) do
  (Post, ["orders"]) -> place(incoming)
  (_, ["orders"]) -> reply(405, "Use POST")
  _ -> reply(404, "Not found")
end

place : Incoming -> Reply needs Http, Clock
place(incoming) = do
  result = attempt do
    order(incoming)
  end
  match result do
    Ok(item) -> reply(201, "Ordered " <> item)
    Err(InvalidBody(_)) -> reply(400, "Send an item")
    Err(SoldOut) -> reply(409, "Sold out")
    Err(Timeout) -> reply(504, "Try again later")
    Err(StockStatus(_)) -> reply(502, "Try again later")
    Err(NetworkFailure(_)) -> reply(502, "Try again later")
    Err(BadResponse(_)) -> reply(502, "Try again later")
    Err(RequestRefused(_)) -> reply(502, "Try again later")
  end
end

order : Incoming -> Text
  needs Http, Clock
  fails InvalidBody, SoldOut, StockStatus, Timeout, NetworkFailure, BadResponse, RequestRefused
order(incoming) = do
  item = decode_body(incoming, body -> Json.decode_at(body, [Json.Key("item")], Json.as_text))
  response = Clock.timeout(seconds(2)) do
    Http.send(request(Get, "https://stock.example.com/stock?item=" <> encode_component(item)))
  end
  match response.status do
    200 -> item
    404 -> fail SoldOut
    status -> fail StockStatus(status)
  end
end

reply : (Int, Text) -> Reply
reply(status, body) = { status: status, headers: [], body: body }

provider stock : Http needs Clock do
  send(call) = match call.url do
    "https://stock.example.com/stock?item=tea" -> { status: 200, body: "" }
    "https://stock.example.com/stock?item=slow" -> do
      Clock.wait(seconds(5))
      { status: 200, body: "" }
    end
    _ -> { status: 404, body: "" }
  end
end

post : Text -> Incoming
post(body) = { method: Post, path: ["orders"], query: [], headers: [], body: body }

test "each outcome has its own status" with Http = stock do
  expect handle(post("{\"item\":\"tea\"}")) == reply(201, "Ordered tea")
  expect handle(post("{\"item\":\"jam\"}")) == reply(409, "Sold out")
  expect handle(post("{\"item\":\"slow\"}")) == reply(504, "Try again later")
  expect handle(post("{}")) == reply(400, "Send an item")
end
~~~

Run the test and build the program.

~~~sh
cork verify Shop.crk --cases 20
cork build Shop.crk
~~~

The item goes into the query on purpose. `encode_component` leaves dots alone, and as a path segment an item of `..` would change which path is requested.

`handle` has no `fails` clause. If you add a failure to `order` and forget to give it a status, the check fails. A reply without a `content-type` header is sent as plain UTF-8 text.

## Connect it to a server

Save this as `shop.mjs`.

~~~js
import { httpClient } from '@cstmr-ai/cork/lang/adapters/http.mjs'
import { requestHandler } from '@cstmr-ai/cork/lang/adapters/http-handler.mjs'
import { start } from './out/Shop.js'
import { network } from './out/HttpFetch.js'
import { real_clock, real_js, withSignal } from './out/crk_runtime.js'

export async function openShop(fetch = globalThis.fetch) {
  const http_client = httpClient({ origins: ['https://stock.example.com'], fetch })
  const app = await start({ Http: network, Clock: real_clock, Js: real_js }, { host: { http_client } })
  const handler = requestHandler({
    handle: (incoming, signal) => withSignal(app, signal).handle(incoming),
    report: ({ kind, error }) => console.error(kind, error)
  })
  return { handler, stop: () => app.stop() }
}
~~~

`handler` takes a standard `Request` and returns a promise of a `Response`. `withSignal` cancels the Cork call when its client disconnects. Other calls keep running.

`report` is required. It receives the cause of every 500.

To serve it with plain Node, save this as `server.mjs` and run `node server.mjs`.

~~~js
import { createServer } from 'node:http'
import { nodeListener } from '@cstmr-ai/cork/lang/adapters/http-node.mjs'
import { openShop } from './shop.mjs'

const { handler, stop } = await openShop()
const server = createServer(nodeListener(handler)).listen(3000, '127.0.0.1')
process.once('SIGTERM', async () => {
  server.close()
  await stop()
})
~~~

`stop` cancels calls that are still running, and their clients get 503.

In a framework that exposes the standard `Request`, call the handler in a route. In Hono that is `app.all('*', context => handler(context.req.raw))`.

## Test the whole path without a network

Call the handler directly and replace `fetch` with the fake. Save this as `check.mjs`.

~~~js
import { fakeFetch } from '@cstmr-ai/cork/lang/adapters/http-fake.mjs'
import { openShop } from './shop.mjs'

const { handler, stop } = await openShop(fakeFetch(request => {
  if (request.url.endsWith('=tea')) return new Response('')
  if (request.url.endsWith('=jam')) return new Response('', { status: 404 })
  throw new Error('offline')
}))
for (const body of ['{"item":"tea"}', '{"item":"jam"}', '{"item":"ice"}', 'tea']) {
  const response = await handler(new Request('http://localhost/orders', { method: 'POST', body }))
  console.log(response.status, await response.text())
}
await stop()
~~~

~~~sh
node check.mjs
~~~

The output shows an order, a sold-out item, an unreachable stock service and a body that is not JSON.

~~~text
201 Ordered tea
409 Sold out
502 Try again later
400 Send an item
~~~

## Know what the adapter answers

These answers contain only the status phrase. Cork is never called for the 4xx and 501 rows.

| Status | Reason |
| --- | --- |
| 400 | The path, query or body is not valid UTF-8, or an escape such as `%zz` is broken, or `Content-Length` is not a number. |
| 413 | The body is larger than `maxBytes`, which is 1 MiB by default. |
| 415 | The body is compressed or declares another charset, or `Content-Type` is not a media type. |
| 501 | The method is not one of the seven in `Method`. |
| 500 | The program has a defect, the reply is invalid or `handle` still declares a failure. |
| 503 | The application is stopping. |

A reply is invalid when its status is outside 200 to 599, HTTP cannot carry one of its headers, or it sets `Connection`, `Content-Length`, `Expect`, `Host`, `Keep-Alive`, `Proxy-Connection`, `TE`, `Trailer`, `Transfer-Encoding` or `Upgrade`, which belong to the server. A `HEAD` request gets the status and headers without a body.

## Know the limits

- **Path segments are not safe file paths.** The URL parser first resolves whole `.` and `..` segments. The rest are decoded after splitting, so one can contain `/`, `..` or a null character, for example from `..%2Fx`.
- **Cookies need a CSRF defence.** `decode_body` does not check `content-type`, so a form on another site can send a body that it accepts. If you sign users in with cookies, check the origin or the content type.
- **Reports can hold private data.** The `error` value can quote whatever the program was working on. Filter it before you send it to a log service. `nodeListener(handler, report)` takes the same kind of function for other handlers and for a response body that fails. Without one, it prints one fixed line that says whether the handler, the response body or the sending failed, and nothing from the error.
- **Time limits are yours.** `Clock.timeout` limits your calls to other services. The `requestTimeout` of the Node server limits slow uploads.
- `nodeListener` gives every `Request` a `localhost` URL, because the client controls the `Host` header. The header itself still arrives in `headers`.
- A client that is still uploading may see a closed connection instead of the 413.
- Request and reply bodies are text, and a reply is sent whole.
- The adapters are tested on Node.js 24 and Hono 4.13.28.

See [services and timeouts](services.md) for cancellation and [decode external data](data.md) for larger JSON bodies.
