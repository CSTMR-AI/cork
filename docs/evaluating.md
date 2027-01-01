# Evaluate Cork for a team

Cork is an ISC-licensed developer preview. A useful pilot asks whether catching one recurring mistake earlier justifies maintaining a second language, compiler pin and JavaScript boundary. Start with a rule whose current behaviour you can measure and restore.

## Decide what to pilot

1. **Choose a small decision.** Try a discount calculation or a reservation rule with known failure cases. Keep the existing implementation available. Follow [Adopt one rule](adoption.md).
2. **Agree on the evidence.** Collect representative inputs, expected failures, output formats and the order of significant service calls. Use isolated data and keep live writes out of the comparison.
3. **Run both implementations.** Include a wrong answer that still has the right type. Try an accidental service call. Record what the checker caught, what tests caught and what a reviewer had to find.
4. **Count the ongoing work.** Include learning time, CI and build changes, adapter maintenance, debugging generated output and an upgrade rehearsal. Ask a second maintainer to change the rule and restore the old implementation.
5. **Make the decision.** Expand only if the team can explain discrepancies, reproduce the build, roll back safely and identify a benefit over its existing controls. The [TypeScript comparison](examples.md#when-typescript-is-enough) gives reasons to keep a small rule in TypeScript.

## Risks to budget for

- **Maturity.** The released line on `main` is 0.1.0-preview.2. The [roadmap](roadmap.md) separates it from unreleased work, including nested modules and table ownership. Keep development experiments isolated.
- **Scope.** The checker follows Cork declarations. It cannot certify business correctness, host access controls or durable writes. Review [known issues](guarantees.md), check whether the [opaque error payload case](guarantees.md#opaque-records) affects your pin and test actual adapters independently.
- **Operations.** CI tests Ubuntu with Node.js 24. Validate your own target, performance and deployment constraints. Pin the compiler and keep its runtime, library and generated files together. Rehearse [upgrading and rolling back](upgrading.md).

## Support and release policy

The [ISC licence](../LICENSE) permits use, copying, modification and distribution subject to its notice terms and disclaims warranties. Use [GitHub issues](https://github.com/CSTMR-AI/cork/issues) for ordinary reports with a small reproduction. Follow the [security policy](../SECURITY.md) for private reports.

The [Stability Charter](stability.md) calls for compatibility checks against historical contracts, human review, migration guidance and rollback. Rejection of previously accepted code or a change in meaning requires a separate decision. A passing gate covers a finite set of cases. The preview has no lifetime source compatibility promise.

| Question | Current position |
| --- | --- |
| Support windows, response commitments and deprecation schedule | Not yet decided. There is no long-term support schedule. |
| Beta criteria and date | Not yet decided. |
| What must happen before a stable line? | Freeze the core language and publish a support window, deprecation schedule and migration policy. |
| Complete 1.0 criteria and release date | Not yet decided. |
