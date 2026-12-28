# Decode external data

Your order endpoint returns an ID of `9007199254740993`. Converting it to a JavaScript Number rounds it before the application can validate the order. Prices also need a precise policy for decimal places.

Read the response as text. Let the decoder decide which fields become integers, decimals or strings.

## Preserve the original digits

~~~crk
module Order export (Line(..), lines)
import Json
import Result

type Line = { id: Int, price: Decimal }

line : Json.Value -> Result(Line, Json.Problem)
line(value) = do
  id = Json.decode_at(value, [Json.Key("id")], Json.as_int)
  price = Json.decode_at(value, [Json.Key("price")], Json.as_decimal)
  Result.map2(id, price, (number, amount) -> ({ id: number, price: amount }))
end

lines : Text -> Result(List(Line), Json.Problem)
lines(
  body
) = chain(
  Json.parse(body),
  order -> Json.decode_at(order, [Json.Key("items")], items -> Json.list_of(items, line))
)

test "adapt external records without rounding money or long identifiers" do
  data = "{\"items\":[{\"id\":9007199254740993,\"price\":10.35,\"extra\":null}]}"
  expect lines(data) == Ok([{ id: 9007199254740993, price: 10.35d }])
end

test "an invalid item identifies the failing field" do
  data = "{\"items\":[{\"id\":1,\"price\":2},{\"id\":2,\"price\":\"N/A\"}]}"
  location = [Json.Key("items"), Json.Index(1), Json.Key("price")]
  expect lines(
    data
  ) == Err(Json.Expected(location, "plain decimal with at most six fractional digits"))
end
~~~

Run both examples. The first keeps the ID intact, reads a fixed-point price and ignores an extra field. The second identifies the price of the second item. A path with `Json.Index(1)` uses zero-based indexing.

## Follow the decoder

- `Json.parse` keeps the original number spelling. `chain` only calls the next step on success.
- `Json.decode_at` follows a path and attaches that location to any error.
- `Json.as_int` and `Json.as_decimal` validate different numeric formats. The price decoder accepts plain decimals with at most six fractional places.
- `Result.map2` builds a line when both field decoders succeed. `Json.list_of` applies that decoder to each item.

The type `Result(List(Line), Json.Problem)` forces a choice at the boundary. The caller can format a message for a human, reject the order or ask the sender for a correction.

## Call from JavaScript

Use `await response.text()` at a fetch boundary for this decoder. By the time `response.json()` returns, rounding may already have occurred. On output, decide whether downstream systems accept a large integer as digits or require a string. Standard `JSON.stringify` throws on a raw BigInt.

The [TypeScript client](../lang/examples/wire/read.mts) formats both fields explicitly. See [the library guide](../lang/stdlib/README.md#read-a-json-api-response) for duplicate keys, missing values and error reporting.
