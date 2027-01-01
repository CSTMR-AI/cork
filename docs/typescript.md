# Cork for TypeScript developers

Start with a pure rule behind a small API. Keep UI events, third-party SDKs and deployment in the existing host. Cork emits JavaScript modules and TypeScript declarations, so you can switch one call site and compare answers.

## A rule in TypeScript

The first card is free. Each extra card costs 250 cents. Use Node.js 24 with `tsc` and [`cork`](getting-started.md#install-in-an-application) on your path. In an empty directory save `receipt.ts`.

~~~ts
function charge(cards: bigint): bigint {
  return cards <= 1n ? 0n : (cards - 1n) * 250n
}

console.log(String(charge(3n)))
~~~

~~~sh
tsc --strict --target ES2022 receipt.ts
node receipt.js
~~~

## The same rule in Cork

Save `Receipt.crk`. The signature sits above its equation. The test fixes the price and the law checks how it changes.

~~~crk
module Receipt export (charge)

charge : Int -> Int
charge(cards) = if cards <= 1 then 0 else (cards - 1) * 250

test "three cards" do
  expect charge(3) == 500
end

law "one extra paid card" for n: Int when n >= 1 do
  expect charge(n + 1) == charge(n) + 250
end
~~~

~~~sh
cork verify Receipt.crk --all --fresh
cork build Receipt.crk
~~~

The TypeScript program prints `500`. Verification runs the example and samples the law. Both functions treat negative counts as free. If a negative count indicates bad input, decide how callers should handle it before porting the rule. Import `charge` from `./out/Receipt.js` and inspect `out/Receipt.d.ts` for its generated type. The result is a `bigint`.

## What changes at the call site

| In a TypeScript application | In Cork |
| --- | --- |
| A union with a discriminant and a `switch` | Declare constructors and cover every case in equations or `match`. Use an [opaque type](glossary.md#data-and-functions) to hide construction. |
| A nullable value or optional lookup | Return `Maybe(a)`. Match `Some(value)` and `None`. |
| A returned result union or a thrown exception | Return explicit `Result` data or declare typed failures with `fails`. `attempt` turns catchable failures into data. A defect bypasses it. |
| A dependency passed as an object, or read from module scope | Declare a service in `needs` and supply a provider. The checker follows requirements through callers. |
| An interface describing object members | Use a record for fields. A Cork interface instead selects operations for a type or type constructor, such as `Eq` or `Functor`. |
| A synchronous function or `Promise` | A pure wrapper like `charge` is synchronous. A wrapper with just typed failures returns a synchronous result. Call a service method on a started application and await its result. |

A plain TypeScript type annotation disappears from the emitted code. Cork's generated wrappers also check and copy data at runtime. Measure [the cost](benchmarks.md) for your call pattern. Next, [adopt one rule](adoption.md), [call a host service](javascript.md) or look up [everyday idioms](idioms.md).
