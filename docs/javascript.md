# JavaScript and TypeScript

The library starter shows a plain function call. Now let Cork calculate a quote while TypeScript supplies product data. A customer buying two 299-cent items should see 598 cents. A promotion changes the lookup for just one request.

## Run the host starter

Start from a [local installation](getting-started.md#install-in-an-application) in an application directory.

~~~sh
npx --no-install cork init shop --template host
npx --no-install cork interop shop
npx --no-install cork build shop
node shop/shop.mts
~~~

The result is `598n 500n`. Node.js 24 can run this `.mts` example directly. The generated declarations in `shop/out` describe your API. Use a strict TypeScript check in your host project too. Running TypeScript through Node strips its types.

## Declare what the host supplies

The key part of `shop/src/Prices.crk` is the adapter declaration. The full module also exports the record and a pure price helper. Open the [complete Cork source](../lang/examples/host/Prices.crk) alongside this excerpt.

~~~text
foreign "host:shop" do
  lookup : Text -> Maybe(Item) needs Js fails JsError, BadData
end

quote : (Text, Int) -> Maybe(Int) needs Js fails JsError, BadData
quote(sku, quantity) = map(lookup(sku), item -> cents(item) * quantity)
~~~

`None` means the SKU was absent. A thrown exception or rejected promise becomes `JsError`. A callback returning the wrong shape raises `BadData`. These outcomes let a caller distinguish an empty result from a broken integration.

## Implement the callback

Here is `shop/shop.mts`. The generated `$Host` type checks the name, arguments and return type of each callback. The final `AbortSignal` belongs to the running call.

~~~ts
import { start, type $Host } from './out/Prices.js'
import { fromNullable, none, real_js, some, toNullable, unwrap, withApp } from './out/crk_runtime.js'

const host = {
  shop: {
    async lookup(sku, signal) {
      signal.throwIfAborted()
      return sku === 'tea' ? some({ title: 'Tea', price: 299, note: fromNullable('hot') }) : none
    }
  }
} satisfies $Host

export const prices = await withApp(start({Js: real_js}, {host}), async app => {
  const normal = toNullable(unwrap(await app.quote('tea', 2)))
  const promo = app.withHost({
    shop: { lookup: () => some({ title: 'Tea', price: 250n, note: none }) }
  })
  const discount = toNullable(unwrap(await promo.quote('tea', 2)))
  return [normal, discount]
})
console.log(...prices)
~~~

The normal view uses the startup lookup. `withHost` returns another view with the promotional lookup. The views share lifecycle and provider state. Use a separate application when you need separate state.

Use fully qualified service names as keys in the first argument to `start`. A short key works when it identifies a single service across the application and its providers. If two services share the name `Charge`, supply both full keys, as in `start({"Billing.Payments.Charge": payments, "Billing.Refunds.Charge": refunds})`. Using `Charge` for either one is ambiguous.

## Interpret the return value

| Cork | JavaScript at this boundary |
| --- | --- |
| `Int` | A BigInt comes back. Callers may supply a BigInt or a safe integer. |
| `Text` | A string |
| `Maybe(a)` | Use `some` and `none`, or `fromNullable` and `toNullable`. |
| `Result(a, e)` | Inspect the success or failure tag. `unwrap` throws on failure. |
| A pure, supported export | A direct synchronous call |
| An effectful application method | A promise resolving to a tagged result for language-level success or failure |

Invalid arguments can cause a `TypeError`. Cancellation, runtime defects and calls after shutdown can reject the promise. Handle those separately from typed failures. `withApp` stops the application after the body finishes, including exceptional exits. Await your calls inside it.

## Keep the boundary small

Use the host for an SDK, network call or browser API. Put pricing, validation and recovery policy in Cork. Forward the abort signal to cancellable work and settle the promise when work ends. A callback that never settles can stall shutdown. To cancel a single call from the host, [pass an `AbortSignal`](../lang/compiler/README.md#application-supplied-callbacks) through `withSignal`.

Use `cork interop shop/src/Prices.crk --stub host:shop` for a starting implementation. For API responses [decode the raw text](data.md) before JavaScript can round an integer. The [interop reference](../lang/compiler/README.md) describes other supported data shapes, error identity and source maps.
