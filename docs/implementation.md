# Implementation status

Which parts of the [specification](../lang/SPEC.md) does this build demonstrate? The website runs the [architecture conformance suite](https://github.com/CSTMR-AI/cork/tree/develop/conformance) and shows one result per case. The suite covers selected behaviours. For the rest of the language, consult the [guarantees and limits](guarantees.md), [samples](../lang/SAMPLES.md) and [roadmap](roadmap.md).

## Reproduce the results

From the repository root with Node.js 24 and Git, run `node conformance/run.mjs --json`. The report names the historical architecture baseline. The suite runs the compiler in your checkout. Use `node lang/cork version --json` to identify it.

Each case compares the compiler's outcome with a saved expectation, called a pin. A mismatch or runner error stops the website build. Run `node conformance/run.mjs --strict` to fail on pending cases and known gaps too.

- **Implemented** means the case passed, including cases where the compiler must reject a program.
- **Pending** means the proposed guarantee is still missing. The pin records today's behaviour so that a change is visible.
- **Known gap** means the case confirms a limitation. A matching pin can still leave that limitation in place.

## Architecture checks

Search the website by case ID or behaviour to jump to a row. Look up its input in `conformance/cases.mjs` at the same revision. In a checkout, run `npm run docs:build` after [installing the contributor tools](../CONTRIBUTING.md#run-the-compiler) and open `dist/docs/implementation.html` for the table at your revision.
