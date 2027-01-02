# Call an HTTP service

An order service returns an ID of `9007199254740993`. It can also answer 404, take too long or go offline. The caller should see each case separately and keep every digit of the ID.

`HttpClient` gives Cork an `Http` service. You send a method, URL, headers and body, and get back a status and the body text. This feature is on `develop` and is not in any release yet.

## Write the program

Save this as `Orders.crk`.

~~~cork host
module Orders export (newest, UnexpectedStatus)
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
import Json

error UnexpectedStatus(Int)

newest : Text -> Maybe(Int)
  needs Http, Clock
  fails NetworkFailure, BadResponse, RequestRefused, Timeout, UnexpectedStatus
newest(customer) = do
  base = request(Get, "https://api.example.com/newest/" <> encode_component(customer))
  response = Clock.timeout(seconds(2)) do
    Http.send({ base | headers: [("accept", "application/json")] })
  end
  match response.status do
    200 -> Some(order_id(response.body))
    404 -> None
    status -> fail UnexpectedStatus(status)
  end
end

order_id : Text -> Int fails BadResponse
order_id(body) = do
  parsed = chain(Json.parse(body), value -> Json.decode_at(value, [Json.Key("id")], Json.as_int))
  match parsed do
    Ok(id) -> id
    Err(_) -> fail BadResponse("expected an order id")
  end
end

provider shop : Http needs Clock do
  send(call) = match call.url do
    "https://api.example.com/newest/ada" -> { status: 200, body: "{\"id\":9007199254740993}" }
    "https://api.example.com/newest/slow" -> do
      Clock.wait(seconds(5))
      fail NetworkFailure("ETIMEDOUT")
    end
    _ -> { status: 404, body: "" }
  end
end

test "an order, a missing customer and a slow service" with Http = shop do
  expect newest("ada") == Some(9007199254740993)
  expect newest("bo") == None
  expect newest("slow") fails Timeout
end
~~~

Run the test and build the program.

~~~sh
cork verify Orders.crk --cases 20
cork build Orders.crk
~~~

The test supplies its own `shop` provider, so it needs no network and no JavaScript. The slow answer takes no real time, because tests use a simulated clock. `--cases 20` shortens the generated checks that come with the library modules.

The program never calls `HttpFetch` itself. The import makes the build write `HttpFetch.js`, which holds the provider for the host.

## Connect it to the network

Save this as `orders.mjs`.

~~~js
import { httpClient } from '@cstmr-ai/cork/lang/adapters/http.mjs'
import { start } from './out/Orders.js'
import { network } from './out/HttpFetch.js'
import { real_clock, real_js, withApp } from './out/crk_runtime.js'

export function newest(customer, fetch = globalThis.fetch) {
  const http_client = httpClient({ origins: ['https://api.example.com'], fetch })
  const app = start({ Http: network, Clock: real_clock, Js: real_js }, { host: { http_client } })
  return withApp(app, orders => orders.newest(customer))
}
~~~

`origins` lists every scheme, host and port that the program may contact. The same list applies to redirects.

## Test the host without a network

`fakeFetch` takes a function from a standard `Request` to a `Response`. The rest of the adapter is the same code as in production. Save this as `check.mjs`.

~~~js
import { fakeFetch } from '@cstmr-ai/cork/lang/adapters/http-fake.mjs'
import { newest } from './orders.mjs'

const fetch = fakeFetch(request => {
  if (request.url.endsWith('/ada')) return new Response('{"id":9007199254740993}')
  if (request.url.endsWith('/moved')) return Response.redirect('https://other.example/')
  throw new Error('offline')
})
for (const customer of ['ada', 'moved', 'bo']) {
  const { tag, args: [value] } = await newest(customer, fetch)
  console.log(customer, tag, value.tag, value.args[0])
}
~~~

~~~sh
node check.mjs
~~~

The output shows an exact ID, a refused redirect and a network failure.

~~~text
ada Ok Some 9007199254740993n
moved Err RequestRefused origin not allowed
bo Err NetworkFailure network error
~~~

## Handle each failure

| Result | Meaning |
| --- | --- |
| A response | The server answered. Every status counts, including 404 and 503. |
| `NetworkFailure(code)` | No complete answer arrived. The code can be `ECONNREFUSED`, for example. |
| `BadResponse(reason)` | The answer was not valid HTTP, not UTF-8 or too large, or it redirected too often. |
| `RequestRefused(reason)` | The request broke a rule, such as the origin list. A refused redirect means that only the earlier requests were sent. |
| `Timeout` | Your `Clock.timeout` expired and the request was aborted. |

**Always set a time limit.** A call without `Clock.timeout` has only the limits built into Node, which allow minutes of silence and set no limit on the whole call.

Nothing is retried. The server may have acted on a request that ended in `NetworkFailure` or `Timeout`, so retry only when repeating the call is safe.

## Know the limits

- Bodies are text. The limit is 10 MiB after decompression. Set `maxBytes` to change it.
- A cut answer can look complete. If the server declares no length and closes the connection early, a plain or compressed body arrives short with no error, because `fetch` does not report it. Decode the body and check that it has what you need.
- Redirects follow the rules of the fetch standard, up to 20 times. When the origin changes, only the `accept`, `accept-language`, `content-language` and `content-type` headers are sent on. A 307 or 308 redirect also sends the body on.
- The origin list compares names. It does not check which address a name resolves to.
- URLs with a user name or password are refused, and so are headers that control the connection, such as `host`.
- Failure reasons never quote a URL, header or body. Your own logs still need care with a `Request` value, which can hold credentials.
- Response headers are not returned.
- The adapter is tested on Node.js 24. Browsers hide redirects and are not supported.

See [answer web requests](requests.md) for the other direction, [services and timeouts](services.md) for cancellation and [decode external data](data.md) for larger JSON bodies.
