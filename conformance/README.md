# Cork architecture conformance

Run `npm run test:conformance` with Node.js 24 to run the regression tests and
the default suite. To run the suite alone, use `node conformance/run.mjs`.
Add `--strict` to require all pending cases and known gaps to be resolved.
Add `--json` in either mode for a structured report.

The runner compares the entire outcome tuple with the case's pin. It checks
`exitCode`, `ok`, `diagnosticCodes` (including warnings, order and duplicates),
`command` and `stderr` exactly.

To pin wording, add `diagnosticMessages` to the expected tuple. It lists the
exact `message` strings from the JSON `diagnostics` array in order, including
duplicates. A missing message or a change in whitespace fails the pin.
The comparison uses the full strings before the runner adds locations or
shortens text for display. Separate `warnings` contribute codes only.
Omit `diagnosticMessages` to leave wording out of the comparison.

[Pending pins](pending.json) record current compiler behaviour. A match
leaves the guarantee pending.

| Case | Text output | JSON `status` |
| --- | --- | --- |
| Non-pending, pin matched | `PASS` | `PASS` |
| Non-pending, pin changed | `FAIL` | `FAIL` |
| Pending, pin matched | `PENDING (pin matched)` | `PENDING` |
| Pending, pin changed | `PENDING-CHANGED` | `PENDING-CHANGED` |

In JSON, each case's `ok` records whether its pin matched. The report's
`ok` records whether the run succeeded in the selected mode. A changed
pending case counts toward both `pending` and `failed`.

## M0 done-when

- [The baseline](baseline.json) pins 0.1.0-preview.3 at `223fb7614328e1ce99e6d8a29f020f234e606652`.
- [Conformance CI](../.github/workflows/conformance.yml) runs the suite on pull requests.
- [ARCHITECTURE-OWNER.md](../ARCHITECTURE-OWNER.md) names CSTMR-AI maintainers
  as architecture owner and documents the review stop rule.
- The suite counts pending cases separately and never reports them as
  `PASS` in text or JSON. It prints `PENDING (pin matched)` for a match
  and `PENDING-CHANGED` for a mismatch, which fails the run.
- Default mode exits 0 only when every non-pending case matches and every
  pending pin matches. A mismatch or runner error fails the suite.
  `--strict` also exits 1 whenever any case is pending or any known gap remains.

## M3 to-do proof

All four M3 cases check a disposable copy of the [to-do project](../examples/m3-todo/cork/).
The clean case requires zero diagnostics. Each other case applies one
[edit](../examples/m3-todo/faults/) and pins the exact code and message.

| Case | Expected result |
| --- | --- |
| `m3-todo-clean` | Project check succeeds |
| `m3-todo-proof` | `TABLE_OWNERSHIP` names `Todos.Store` and `Todos.Store.todos_view` |
| `m3-todo-cycle` | `SOURCE_ERROR` traces the cycle through `Todos.Store` and `TodoApp` |
| `m3-todo-internals` | `SOURCE_ERROR` identifies the private module and its parent |

The [app tests](../examples/m3-todo/README.md) also undo each edit and check
the repaired project.

## M4 capabilities and money

Five active cases check the two export boundaries. A refund writer can use its
granted service. Adding Database or calling Clock under an empty grant must
produce the pinned `CAPABILITY_EXCEEDED` message. Adding AUD and NZD directly
must produce `TYPE_MISMATCH`. Converting AUD to NZD with a directional rate
must pass.

## M5 module cards

The active `m5-module-cards` case pins the full `cards` array and project
`revision` in addition to the outcome tuple. Billing exports an Int constant
and Money by name only. A leaked constructor or a missing section fails
the comparison.

## M6 constant initialization

Eight active cases pin the cycle paths from both `check --json` and
`build --json` for an interface implementation, a supplied provider,
repeated installations of a provider with different dependencies and two
constants linked by an imported generic helper. As for a direct cycle,
a single-file check returns `SOURCE_ERROR` (exit 1) and a single-file build
returns `COMMAND_ERROR` (exit 2) with the source location in the message.

## M7a asynchronous tables

The active `m7a-async-transactions` case runs the [shared database suite](../lang/adapters/conformance.mjs)
on the asynchronous fake, without a server. It covers commits across several
tables, rollback after failures, cancellation and defects, and released
connections. A run that selects no tests fails. The same suite runs on
PostgreSQL with `npm run test:postgres`, as a step of the same required CI job.
There are no pending cases or known gaps.
