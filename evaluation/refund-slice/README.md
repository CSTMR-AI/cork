# What a refund must do

These expectations are written before the Cork and TypeScript versions of the
refund slice, from [Medusa issue 18437](https://github.com/medusajs/medusa/issues/18437)
and the refund rules. Neither version may change them to pass. A change needs its
own reason and applies to both.

## The slice

One operation refunds part of a captured payment. A request has a key, which the
caller chooses, and a positive amount in the payment's currency. The payment has
captured 100 and refunded nothing. The order already owes more than any refund
here, so no credit line is created.

The outcome is `ok`, `over_captured`, `key_reused` or `interrupted`.

## What a scenario observes

| Name | Meaning |
| --- | --- |
| `moved` | Money the payment provider moved, by request key |
| `refunds` | Stored refund rows, amount by request key |
| `transactions` | Stored order transaction rows, negated amount by request key |
| `call` | Provider calls in that step. `one` is exactly one with the request's key and amount. `none` is no call. `optional` allows one, with the same key and amount |

The provider moves money once for each key. `after` is the whole state after the
step.

`order_write` makes the first write of the order transaction fail, after the
provider has succeeded. The refund row must already be stored then.

`stop_after_provider` stops the operation right after the provider succeeds,
before anything local is marked as succeeded. The outcome is `interrupted`. The
refund row stored before the call stays, and its amount stays reserved. Nothing
local says whether the money moved, so a later request leaves that refund open
and does not write its order transaction. A retry of the same key asks the
provider again, which moves nothing more, and then finishes it.

In a `together` scenario both requests start before either finishes. `either`
lists the accepted results. Outcomes are in the order of the requests.

## Settled choices

- A key used again with another amount is refused as `key_reused`.
- A later refund also records an unfinished earlier one, with that refund's own
  key and amount.

## Added after both versions existed

The `stop_after_provider` scenarios were written after the Cork and TypeScript
versions. A review found that the scenarios did not cover a stop between the
provider's success and the first local write. The Cork version already stored
the refund before calling the provider. The TypeScript version did not, so money
could move with no row and a later refund could pass the captured amount.

## Check

```sh
node --test evaluation/refund-slice/check.test.mjs
```

The check reads the file for completeness and agreement. It runs no
implementation, and it cannot show that a scenario is right.

## Not covered

Currencies, zero or negative amounts, credit lines, provider failures before the
money moves, and interruption at other points.
