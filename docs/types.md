# Model the data

A card can be free or have a price in cents. A print order also needs a quantity. Use alternatives when exactly one case applies, and records when the fields belong together.

## Match every price

~~~crk
type Price do
  Free
  Cents(Int)
end

type Line = { price: Price, quantity: Int }

subtotal : Line -> Int
subtotal({ price: Free, quantity: _ }) = 0
subtotal({ price: Cents(n), quantity: q }) = n * q

test "a second print costs another 250 cents" do
  item: Line = { price: Cents(250), quantity: 1 }
  expect subtotal(item) == 250
  expect subtotal({ item | quantity: 2 }) == 500
  expect item.quantity == 1
end
~~~

The two `subtotal` equations match from top to bottom. `Free` carries no value. `Cents(n)` binds the integer to `n`. The wildcard `_` discards the quantity for a free card. Record patterns must account for every field.

Add a third price, `GiftVoucher`, inside `type Price` in the playground. Check the file. Cork points out the missing case. Add an equation for the voucher price. A catch-all pattern would also have covered the new case, so save `_` for cases you really intend to treat alike.

The expression `{ item | quantity: 2 }` creates a new record. The original is still available for the last assertion.

## Give absence a name

A lookup might succeed without finding anything. A `Maybe(Text)` contains `Some(name)` or `None`. You choose where to supply a default.

~~~crk
recipient : Maybe(Text) -> Text
recipient(Some(name)) = name
recipient(None) = "a friend"

test "empty and missing are different" do
  expect recipient(None) == "a friend"
  expect recipient(Some("")) == ""
end
~~~

If a missing value needs an explanation, use `Result(value, error)` with `Ok` and `Err`. A function that raises a typed failure declares `fails` instead. [Choose how to handle failures](effects.md#handle-one-failure).

## Reuse a function across types

A lowercase type variable stands for an unknown type. The same variable means the same type everywhere in the signature.

~~~crk
fallback : (Maybe(a), a) -> a
fallback(Some(value), _) = value
fallback(None, other) = other

test "choose any one type per call" do
  expect fallback(Some(2), 0) == 2
  expect fallback(None, "a friend") == "a friend"
end
~~~

The first call uses `Int` and the second uses `Text`. Try `fallback(Some(2), "a friend")`. The compiler would have to choose two types for `a` in a single call.

## Pick a collection

Use `List(a)` when order matters. A pair `(Text, Int)` groups two values. Use `Dict` for keyed lookups and `Set` for membership. Try `cork find "count occurrences"` or read the [library guide](../lang/stdlib/README.md).

## Return several values

A function may take three parameters, but a pair holds exactly two values. To return three related values, give the fields names. Export the record too when the function is public.

~~~text
module Totals export (Summary(..), summarise)

type Summary = { subtotal: Int, tax: Int, total: Int }

summarise : (Int, Int, Int) -> Summary
summarise(price, quantity, tax) = do
  subtotal = price * quantity
  { subtotal: subtotal, tax: tax, total: subtotal + tax }
end
~~~

When the grouping matters, a nested pair is also valid. For the result type `(Int, (Int, Int))`, return `(a, (b, c))` and use the same grouping when matching it.

## Choose a rounding rule for cents

`Number.to_cents` rounds ties to even. For example, 1.005d gives 100 cents and −1.005d gives −100. When the contract calls for rounding half cents away from zero, use a local Decimal helper.

~~~crk
away_cents : Decimal -> Int
away_cents(amount) = if amount < 0d then -decimal_floor(-amount * 100d + 0.5d) else decimal_floor(amount * 100d + 0.5d)

test "round half cents away from zero" do
  expect away_cents(1.005d) == 101
  expect away_cents(-1.005d) == -101
end
~~~

This gives 101 and −101 respectively. Keep the amount in Decimal through the calculation and test both signs at the half-cent boundary.
