# Why Cork?

A function called `preview` takes a name and returns text. That sounds safe to call on every keystroke. Then someone adds a print call. Can you find every caller that just gained access to a printer?

## Read the contract

~~~text
preview : Text -> Text
print_card : Text -> Unit needs Printer fails OutOfPaper
~~~

Both functions take text. The first declares no services or typed failures. The second asks the caller for access to a printer and says the operation might run out of paper. The checker follows service and failure requirements through helpers, branches and effectful blocks. A caller can supply the service, handle the failure or declare what still escapes.

That makes a useful review question possible. Did this change give a function a new responsibility? The difference shows up in its signature. [Try the printer example](effects.md).

## Pass a refund approval to a caller

A payment function can require an approval value instead of accepting any refund ID. Here the module exports a factory and a function that reads the approved ID.

~~~crk
module Refunds export (ApprovedRefund, approve, approved_id)
opaque type ApprovedRefund = { refund_id: Int }

approve : Int -> ApprovedRefund
approve(refund_id) = { refund_id: refund_id }

approved_id : ApprovedRefund -> Int
approved_id(approved) = approved.refund_id

test "the approval travels as a value" do
  expect approved_id(approve(7)) == 7
end
~~~

On this build, a caller outside `Refunds` cannot construct an `ApprovedRefund` with a record literal. [Decoding an error payload can bypass the factory](guarantees.md#opaque-records). The test checks the ID that comes back. A real approval function would also need to check permission and amount.

## Compare the trade-offs

| If your team has… | What Cork adds | What you take on |
| --- | --- | --- |
| TypeScript unions for domain errors | The checker tracks failures through calls and knows which alternatives you handled | A second syntax and generated declarations |
| Dependency injection for I/O | Every declared service shows up on the paths that use it | Explicit service boundaries and adapters |
| A suite of example tests | Laws with generated inputs, shrinking and replay, plus a simulated clock | Designing generators, preconditions and useful claims |
| Lint rules for imports | [Nested modules and declared dependencies](modules.md) with cycle checks | Reviewing [architecture diff limits](modules.md#what-to-review-by-hand) |
| Conventions for database writes | [Owned tables and read-only views](tables.md) | Designing the owner’s API, transactions and migrations |
| A large JS application | ESM output and a typed host interface for one module at a time | A compiler version and build step to manage |

TypeScript is a good choice when your main problem is describing browser APIs or libraries. Cork is especially useful for decisions whose behaviour matters across many callers. Consider billing, reservations, approval rules and input validation. Start with a rule that is easy to compare with the existing implementation.

## What does the compiler guarantee?

It checks types, pattern coverage and declared service and failure requirements in Cork code. It can reject an accidental effect even when the return value is correct. It cannot inspect arbitrary JavaScript for undisclosed side effects. A host callback can throw, lie about data or ignore cancellation. Keep real I/O in narrow adapters and test them against the host.

A valid program can still calculate the wrong total. Write an example for the price you promised, then a law for a property such as nonnegative discounts. The verifier labels **Sampled** results separately from **Exhaustive** checks. Neither establishes that the business rule itself was the right one.

In checked Cork source, a module can hide a record’s fields and export a function to validate new values. On affected compiler revisions, including `fc34e15`, callers can bypass that function by decoding an error carrying the record. Check [whether your pin is affected](guarantees.md#opaque-records) and validate external data at the boundary.

The [roadmap](roadmap.md) separates released features from work on `develop` and future proposals. The [examples gallery](examples.md) compares a to-do app with a strict TypeScript baseline. Try the three edits and see which ones the behaviour tests catch.

## Is it stable?

Cork is a developer preview targeting Node.js 24 and modern JavaScript. There is a working compiler, a local playground, editor tooling and an executable test suite. The language, standard library and generated interfaces can still change. Pin a version and [make the first adoption reversible](adoption.md).

## What does it cost at runtime?

A build emits JavaScript, declarations and a shared runtime. Exact integers use BigInt. Effects and verification have runtime support. You can inspect the generated files and measure your own hot path. There is no universal speed or bundle-size claim. If a tiny payload, broad package ecosystem or older JS engine is a hard requirement, measure that first.

## Does the whole team need to switch?

No. Export one function. JavaScript and TypeScript callers can stay where they are. Review the generated declaration together with its consumers and keep a simple way back to the existing code. The [library starter](getting-started.md#choose-a-starter) makes a good first pull request.
