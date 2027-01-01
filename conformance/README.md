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
