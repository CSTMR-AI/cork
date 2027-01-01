# What should the compiler know about architecture?

Imagine a change to the way an app completes a task. The new code writes directly to a table. It fits in one line, uses the right key type and introduces no import cycle. Who gets to decide whether that write belongs there?

Cork’s design thesis is that **a program should say which module can change a piece of data and which operations other modules can use**. The compiler can then check those decisions as callers change. A reviewer still has to decide whether the right module owns the data and whether the operation does the right thing.

## What this build checks

Follow the [to-do example](examples.md#a-to-do-list-in-cork-and-typescript) on `develop`. The app calls `Todos.Store.complete`. The store checks the removal flag and updates the completion flag in a transaction. Three different parts of the design matter.

- **Visibility.** The parent exports `Store` and keeps `Internal` private. The store can use its sibling’s title helper. An outside Cork module gets an error if it tries to import that sibling. [Nested modules](modules.md) share a file with their parent.
- **Authority to write.** The store declares the tables. The app can read through exported views. Even with `needs Database`, the app cannot directly write the store’s title table in checked Cork source. The [ownership diagnostic](diagnostics.md#table_ownership) points to the boundary.
- **What changes together.** The store lists its local tables for each [transaction](tables.md#choose-a-transaction-boundary). Completion involves the removal and completion flags. A transaction cannot span owners or include a call to an external payment service. Host code can still use the raw adapter.

Splitting the app into shorter files would leave a shared database handle just as powerful. An acyclic dependency graph can still funnel unrelated work through a single helper. Cork rejects import cycles and warns about [high numbers of importers](modules.md#review-a-change-against-git). Review the API of a widely used module before deciding whether to split it.

## Carry a decision to its caller

Suppose a refund request names an amount in cents. A second lookup by ID could pick up a later amount. Pass the approved terms to the next step. Here the approval holds just one amount in a single currency. Save the example as `Refund.crk`.

~~~crk
module Refund export (Policy, record)
  module Policy export (Approved, approve, amount)
    opaque type Approved = { cents: Int }

    approve : (Int, Int) -> Maybe(Approved)
    approve(requested, available) =
      if requested > 0 and requested <= available then Some({ cents: requested }) else None

    amount : Approved -> Int
    amount(value) = value.cents
  end

  record : Policy.Approved -> Int
  record(value) = Policy.amount(value)

  test "keep the approved amount" do
    expect match Policy.approve(8000, 8000) do
      Some(approval) -> record(approval)
      None -> 0
    end == 8000
    expect match Policy.approve(8001, 8000) do
      Some(_) -> false
      None -> true
    end
  end
end
~~~

Try replacing `record(approval)` with `record(8000)`. The checker reports [TYPE_MISMATCH](diagnostics.md#type_mismatch) even though the number is right. Now restore the call and change `<=` to `<`. The types still fit. The first expectation catches the lost boundary case.

This is an API pattern using existing types. The caller supplies the available balance, so the example trusts that input. The recording step just returns an amount. It makes no payment. A real implementation needs a trusted source for the balance, a destination, a currency, a way to handle retries and a check for competing claims. The type alone cannot prevent a second lookup, a second approval or repeated use of the same value.

Read the [opaque record limits](guarantees.md#opaque-records) for your revision. The checker normally rejects direct construction outside the owner. [Issue #9](https://github.com/CSTMR-AI/cork/issues/9) describes a separate path on `develop` at `fc34e15`. An outside consumer can declare an error carrying the opaque record and decode an error union to obtain the record without calling the factory. This checkout has the same checker. [M4, PR #31](https://github.com/CSTMR-AI/cork/pull/31) rejects that declaration as of `79cd181` on the proposal branch. Review host inputs and the compiler pin before relying on this boundary.

## Review a change with an agent

Start with the operation that matters to the caller. Ask the agent to explain who can invoke it, what it can change and which test would fail if its rule changed.

1. Use `cork explore` for the project map. Inspect one declaration with `cork context`. Its `--max-bytes` limit applies to the UTF-8 excerpt. JSON metadata costs extra. Use `cork why` to follow static dependencies.
2. Check the project and compare the working tree with a Git revision using [architecture diffs](modules.md#review-a-change-against-git). Look for a new dependency, a newly public module or a changed export. Ask why the caller needs that access.
3. Review the implementation and run [examples and laws](testing.md). An unchanged API can hide a wrong comparison. The diff also has [known omissions and false changes](modules.md#what-to-review-by-hand), including changes to public interface implementations and comparisons across manifest edits.

Keeping a small, explicit service interface makes it possible to [supply a test provider](services.md) and check which calls occurred. Test the real adapter separately. Neither a simulated provider nor a module boundary can establish what a remote system persisted.

In this development build, the [Money library](services.md#convert-currencies-explicitly) requires explicit conversion before adding amounts in different currencies. [Service bounds](services.md#limit-the-services-an-export-can-use) let a module limit the services an export can use.

## Module cards

A [module card](modules.md#read-a-module-card) separates compiler facts, declared checks and authored explanations and lists omitted details. The [to-do edit](modules.md#change-one-module-using-a-dependency-card) demonstrates one change made from a caller and a dependency card. Measuring the effect on other changes remains open.

## Proposals to evaluate

These ideas are proposals. The current compiler provides no general rule that a decision must come from one policy or be consumed exactly once.

- A decision could bind an amount, currency and destination to one operation. A design for single use would have to explain what happens after a timeout and restart.
- A proposed `cork impact` query could list callers, policies and checks affected by an edit. A searchable inventory of policies could help authors find existing decisions. Neither facility is a command in this build.

The [design case studies](case-studies.md) describe how to compare these ideas with a TypeScript implementation and how to recognise when the simpler change is sufficient.
