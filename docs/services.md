# Services and timeouts

A shopper reserves three cards. The order times out before checkout finishes. When the caller gets control back, are all ten cards available again?

A service states what callers may do. A provider gives those operations an implementation. For this test we can keep a count in memory and use the verification clock.

## Make rollback observable

~~~crk
service Stock do
  reserve : Int -> Unit
  release : Int -> Unit
  available : () -> Int

  law "a reservation can be returned" for quantity: Int when quantity > 0 and quantity <= 10 do
    expect Stock.available() == 10
    Stock.reserve(quantity)
    expect Stock.available() == 10 - quantity
    Stock.release(quantity)
    expect Stock.available() == 10
  end
end

provider warehouse : Stock do
  state : Int = 10
  reserve(n) = state.put(state.get() - n)
  release(n) = state.put(state.get() + n)
  available() = state.get()
end

contract Stock with Stock = warehouse

order : (Int, Duration) -> Unit needs Stock, Clock
order(quantity, duration) = do
  Stock.reserve(quantity)
  ensure do
    Clock.wait(duration)
  cleanup status do
    if status == Completed then () else Stock.release(quantity)
  end
end

test "deadline joins rollback before returning" with Stock = warehouse do
  expect Clock.timeout(milliseconds(10)) do
    order(3, seconds(1))
  end fails Timeout
  expect snapshot(Stock) == 10
  expect Clock.now() == 10
  expect pending_children() == 0
end

test "a completed order keeps its reservation" with Stock = warehouse do
  order(3, milliseconds(0))
  expect snapshot(Stock) == 7
end
~~~

Run the example. The output includes one law and two example tests. The law is part of the `Stock` service. `contract Stock with Stock = warehouse` runs it against this provider. The tests supply the same implementation, each with its own starting state.

## Follow the ten milliseconds

1. `Stock.reserve(3)` changes the count from ten to seven.
2. `Clock.wait(seconds(1))` asks the simulated clock to wait longer than the deadline.
3. The timeout cancels the work after ten simulated milliseconds. The `cleanup` branch sees a non-completed status and returns the three cards.
4. The caller observes `Timeout` after cleanup. The snapshot is ten, the clock reads ten and no child task is pending.

The second test protects the other side of the contract. When the order completes, its reservation must stick. Try changing the cleanup to release every reservation and run both tests again.

## Choose the clock

`cork verify` runs ordinary checks with simulated time. `cork run` uses a real clock. Keep a separate integration check for real adapters. It can have real consequences. Limit those checks to a test account and explicit test data.

If your host calls an external service, pass cancellation through to it. An interrupted local task cannot undo a payment that an external system has already accepted. For that case you need a business-level cancellation or refund operation.

See [the stock example](../lang/examples/stock.crk) and [JavaScript interop](javascript.md) for the two sides of this boundary.

## Give one module permission to write

On `develop`, the checker restricts direct writes to `refunds` in `Billing.crk`
to the owner, `Billing.Refunds`. The parent calls
`Refunds.save` and reads through a published view. Try replacing the call to
`Refunds.save` with `Refunds.refunds.write(1, 100)`. The checker names the
owner and the view.

~~~crk
module Billing export (Refunds, main)
  module Refunds export (refunds_view, save)
    owns table refunds
    publishes view refunds_view
    transaction record(refunds)

    save : (Int, Int) -> Unit needs Database
    save(id, amount) = transaction record do
      refunds.write(id, amount)
    end
  end

  main : () -> Maybe(Int) needs Database
  main() = do
    Refunds.save(1, 100)
    Refunds.refunds_view.read(1)
  end
end
~~~

Run `cork run Billing.crk` to see `Some(100)`. A missing key gives `None`.
Each run and each test starts with an empty simulated store. In another file,
declare `uses Billing.Refunds` and call `Billing.Refunds.refunds_view.read(1)`
with `needs Database`.

`cork arch diff --base REF` lists `Billing.Refunds.refunds_view` in
`exports.changed` if the view reads a different table or its row type changes.
Writing `from refunds` explicitly keeps the same view. See [what to review by hand](modules.md#what-to-review-by-hand).

List every table touched by a transaction in its declaration. A failure
escaping the block rolls back all its writes. A plain write outside the block
takes effect immediately. Follow the [owned tables guide](tables.md) to run a migration and supply a
store from JavaScript. See the [table rules](../lang/SPEC.md#64-owned-tables)
for migrations and the [database adapter](../lang/compiler/README.md#database-adapter)
for sharing a store across JavaScript calls.

## Limit the services an export can use

Suppose a refund has already been approved. The payment step should send the
approved amount without looking it up again. Put a limit on the export so a
later edit that adds `Database` to the signature still fails the check.

~~~text
module Payments export (pay needs PaymentGateway, PaymentGateway)
import Approval
service PaymentGateway do
  send : Int -> Unit
end
pay : Approval.ApprovedRefund(c) -> Unit needs PaymentGateway
pay(refund) = PaymentGateway.send(Approval.amount(refund))
~~~

Keep the constructor of `ApprovedRefund(c)` private in `Approval`. Pass the
result of approval to `pay`. Reading a table inside `pay` or
calling a helper that requires `Database` reports `CAPABILITY_EXCEEDED`.
The checker follows private helpers, callbacks and the interface methods
selected at each call. For example, `min` and `sort` use the `Ord`
implementation for the values being compared. If that implementation
reads a table, the checker reports the bound violation on `pay` first.
Granting `Database` leaves a `MISSING_EFFECT` error on the undeclared
read. The same rule applies when a derived `Generate` calls a custom
generator for a field. An unused `given` constraint adds no service
requirement. Interface methods must stay pure.

The test can supply just the gateway with `with PaymentGateway = fake_gateway`.
If a local provider writes to a table, the bound still counts `Database`,
even when the provider omits it from its declared needs. This includes calls
from the provider's state initializer, which must be pure. When re-exporting
a function, check that its signature and grant expose no private nested names.
If you forward `main`, `cork run` checks that the original result type has
`Show`.

For untrusted JSON, decode transparent input fields and call the owner's
validation function. A JavaScript caller can currently invoke an export with
an unsatisfied concrete `given Json(...)` constraint. Derived container codecs
can also bypass a component's custom decoder and encoder. Either path can
expose a private representation or bypass approval.

Use `needs ()` to forbid service requirements or `needs (PaymentGateway, Clock)`
to permit two. A grant is an upper bound. The signature still tells callers
which services to supply. If a helper omits a service outside the grant,
the checker reports `CAPABILITY_EXCEEDED` on the export. If the grant allows
that service, the helper still needs to declare it or you get `MISSING_EFFECT`.
The checker follows the operations called at each concrete type. Passing
a constraint alone does not use its implementation. Review changes with `cork arch diff`. In the JSON
from `cork explore` and `cork interop`, compare `capabilities` with `needs`.

## Draw random values and identifiers

`Random` works like `Clock`: a function that uses it says `needs Random`.

~~~crk
order_id : () -> Text needs Random
order_id() = Random.uuid()

test "an order ID is a UUID" do
  expect text_length(order_id()) == 36
end
~~~

`Random.int(low, high)` includes both bounds and fails with `InvalidRange` when they are reversed. `Random.short_id()` returns 16 lower-case letters and digits. A host supplies `real_random`, which uses the cryptographic generator. Tests draw a sequence fixed by their seed, so a failure replays. A JavaScript test can supply `seeded_random(7)` instead. Never use it where a value must be hard to guess.

## Write structured logs

Import the bundled `Logging` module. A function that logs says `needs Log`.

~~~crk
import Logging (Log, Level(..), Field(..))

accept : (Int, Text) -> Unit needs Log
accept(id, email) = Log.write(Info, "order accepted", [IntField("order", id), Sensitive("email", email)])

test "an accepted order is logged without the address" do
  accept(7, "ana@example.com")
  expect snapshot(Log) == ["info Main \"order accepted\" order=7 email=[redacted]"]
end
~~~

> **Warning.** `Sensitive` hides a value from the host sink, from pino and from `snapshot(Log)`. A provider that you write in Cork for `Log` receives the value itself, so treat such a provider as code that handles the secret.

The levels are `Debug`, `Info`, `Warning` and `Error`. The fields are `TextField`, `IntField`, `BoolField`, `DecimalField` and `Sensitive`. An opaque value has no field, so pass a value that its module chose to show. A test reads one line for each entry with `snapshot(Log)`. Control and separator characters appear as `\u` escapes, so one entry is one line. A `TextField` that holds the text `[redacted]` reads the same as a `Sensitive` field.

Each entry names the module that wrote it. The host receives `"[redacted]"` for a `Sensitive` value. The message and the other fields arrive as written, so keep secrets and personal data out of them.

`cork run` writes one JSON line for each entry to standard error, as `real_log` does. An application host supplies `real_log`, or `log_sink(write)` to receive each entry. To write through [pino](https://getpino.io), install it and pass your logger:

```js
import pino from 'pino'
import { pino_sink } from '@cstmr-ai/cork/lang/adapters/pino.mjs'
import { log_sink } from './generated/crk_runtime.js'

const supply = {Log: log_sink(pino_sink(pino()))}
```

`pino_sink` is tested with pino 10.4.0. It writes the module as `module` and the fields under `fields`, with integers as text. A repeated field name holds a list of its values. The sink runs while the program waits. An error that it throws, or a promise that it returns, is a defect of that call.

## Convert currencies explicitly

`Money.of` takes a currency marker and an integer number of minor units.
Adding AUD directly to NZD fails the type check. To convert, give the source
and target currencies and a ratio of target to source minor units.

~~~crk
import Money

test "convert five Australian dollars at 108 NZ cents per dollar" do
  fx = Money.rate(Money.AUD, Money.NZD, 108, 100)
  converted = Money.convert(Money.of(Money.AUD, 500), fx)
  expect converted == Money.of(Money.NZD, 540)
end
~~~

Both terms must be positive or the call fails with `Money.InvalidRate`.
Conversion rounds once to the nearest minor unit. Halfway values go to the
even neighbour, so both 2.5 and 1.5 become 2, and −2.5 becomes −2.
See [the runnable examples](../lang/examples/reference/MoneyExamples.crk)
for arithmetic and invalid rates.
