# The refund slice in TypeScript

One of the two implementations that M14 compares. It passes every scenario in
[the expectations](../README.md).

## Layout

| File | Owns |
| --- | --- |
| `src/values.ts` | Branded `Amount` and `RequestKey`, and runtime validation |
| `src/policy.ts` | The decision to move money. Only it can construct an approved or moved refund |
| `src/ports.ts` | The narrow interfaces to the provider, refund rows and order rows |
| `src/refund.ts` | The operation: one request at a time for a payment |
| `src/memory/` | Stand-in stores and provider, each owning its own data |

A refund row is stored before the provider is called and marked as moved after it
answers. Only a moved refund can be written to the order.

An approval has private fields, so an object that looks like one does not type
check. Lint allows type assertions in `values.ts` only, restricts imports between
these files and refuses cycles and files in `src/` that have no entry. Only the
operation may call `confirm`, which turns an approval into a moved refund, and
`policy.ts` may export only the listed names.

The lint and type rules are there to catch mistakes, and the study records which
of its fixed mutations they catch. They are not a defence against an author who
deliberately works around them. An approval written through a wider array type
still type checks.

## Run

```sh
cd evaluation/refund-slice/typescript
npm ci --ignore-scripts
npm test
```

Installing needs the npm registry. The checks then need no network.

## Limits

The stores are in memory, so nothing here shows behaviour across processes or a
database. The one-at-a-time rule holds within one process. Interruption is
covered at the two points the expectations describe. A provider error also
leaves the amount reserved, since it does not say whether money moved. A retry
of the same key finishes it. Nothing releases a reservation for money that never
moves.
