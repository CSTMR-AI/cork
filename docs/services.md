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
