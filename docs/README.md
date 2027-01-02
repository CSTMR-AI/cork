# Cork documentation

Cork is a typed language for JavaScript applications. You can read a function’s signature to find its inputs, output, service dependencies and possible failures. The compiler checks that the implementation keeps those promises.

These guides describe the **0.2.0-preview.3** development package, including unreleased changes since the preview 3 baseline. The released line on `main` is **0.1.0-preview.2**. In a checkout, use `git rev-parse HEAD` and `node lang/cork version --json` to identify the revision and compiler. Offline website pages show the build version and commit when available.

## Start here

### Learn Cork yourself

[Get started](getting-started.md) ([Español](getting-started-es.md)) runs a first program and breaks it twice. Then [read a program](language.md), [model its data](types.md) and [declare effects and failures](effects.md). Follow the [card order lessons](#learn-by-changing-a-card-order) or pick a project in the [examples gallery](examples.md).

- [Ship a card receipt](tutorial.md) takes you from an empty directory to a tested two-module program with a TypeScript host.
- [Syntax reference](syntax.md) shows how to write each form, from literals to service contracts.
- [How do I write this in Cork?](idioms.md) covers everyday idioms with starting points for TypeScript and Python developers.
- [Cork for TypeScript developers](typescript.md) compares one pricing rule and the APIs callers see.

### Use Cork with an agent

[Start with an agent](prompts.md) gives you seven prompts, a first program and a way to check the answer. Set up [editors and coding agents](tooling.md) for a project. [Rewrite my application in Cork](prompts.md#rewrite-my-application-in-cork) asks an agent to migrate every user journey and account for the remaining host code.

### Evaluate Cork for a team

Compare [measured build times, runtime and bundle sizes](benchmarks.md) for a small Cork and TypeScript library.

[Evaluate a pilot](evaluating.md) and weigh [why Cork might help](why-cork.md) against the cost of a second language. Review [guarantees and known issues](guarantees.md), the [roadmap](roadmap.md) and the [Stability Charter](stability.md). [Adopt one rule](adoption.md) in an existing JavaScript or TypeScript app.

## Learn by changing a card order

1. [Read a program](language.md) and format a greeting.
2. [Model the data](types.md) and let the compiler find missing prices.
3. [Declare effects and failures](effects.md) so a preview cannot use the printer by accident.
4. [Test a rule](testing.md) with examples and generated inputs.
5. [Reserve stock](services.md) and test cleanup after a timeout.
6. [Call from JavaScript](javascript.md) and supply an asynchronous lookup.
7. [Decode external data](data.md) without rounding an order ID.

## Work on a real project

- [Internationalize a receipt](internationalization.md) formats dates, numbers and currency and sorts names in a JavaScript host.
- [Tune a Cork application](performance.md) covers collection costs, recursion, execution limits and profiling.
- [Nested modules and architecture diffs](modules.md) covers exports, dependencies and comparing a Git revision.
- [Security and capabilities](security.md) explains where Cork checks end and host responsibilities begin.
- [Document your modules](documenting.md) pairs comments on exports with executable examples.
- [Share code](sharing.md) explains vendoring and import search order.
- [Deploy a Cork build](deployment.md) covers Vite, React, Node, CommonJS and npm libraries.
- [Owned tables](tables.md) covers read-only views, transactions, migrations and a JavaScript adapter.
- [Call an HTTP service](http.md) covers requests, typed failures, allowed origins and a fake for tests.
- [Answer web requests](requests.md) covers a handler, a status for every failure, disconnects and tests without a server.
- [npm recipes](recipes.md) connects Cork to Node, React, fetch, PostgreSQL, environment variables, jose, pino and Vitest.
- [Editors and coding agents](tooling.md) covers completions, structured diagnostics and draft checks.
- [Development evidence](feedback.md) covers opt-in research, privacy, proposals and trials.
- [Debug a Cork program](debugging.md) covers inspecting values, recording calls, replaying failures and reading stacks.
- [Troubleshooting](troubleshooting.md) covers setup, type errors, generated files and runtime surprises.
- [Contributing](../CONTRIBUTING.md) explains the repository and its tests. See [governance](governance.md) to ask a question or propose a change.
- [Upgrade Cork](upgrading.md) covers preview pins, breaking changes and rollback.
- [Move from Crk (historical)](migration.md) explains the original name and tooling changes.
- [Release notes](../CHANGELOG.md) describe the preview and compatibility. [Licence and versions](licence.md) covers redistribution and obtaining a specific revision.

## Reference

| Find | Read | Ask the compiler |
| --- | --- | --- |
| Operations, operators, reserved words, diagnostics and commands | [A–Z index](az.md) | |
| Syntax and precedence | [Syntax reference](syntax.md) | `cork learn` |
| Terms and functional interfaces | [Glossary](glossary.md) | |
| Everyday programming patterns | [Cork idioms](idioms.md) | `cork find "filter"` |
| Language rules | [Specification](../lang/SPEC.md) | `cork learn` |
| Implementation status | [Architecture checks](implementation.md) | `node conformance/run.mjs --json` |
| Worked programs | [Samples](../lang/SAMPLES.md) | `cork examples checkout` |
| Diagnostic codes | [Diagnostic index](diagnostics.md) | `cork check FILE --suggest --json` |
| Commands and manifests | [Compiler reference](../lang/README.md) | `cork help build` |
| Data and operations | [Standard library](../lang/stdlib/README.md) | `cork find "round money"` |
| JS and TypeScript | [Interop reference](../lang/compiler/README.md) | `cork interop` |
| Tests and laws | [Verification](../lang/verify/README.md) | `cork help verify` |
| Agent workflow | [Agent guide](../lang/SKILL.md) | `cork learn effects` |
| Design rationale | [Design thesis](design.md) · [Case studies](case-studies.md) · [Decisions](../lang/DECISIONS.md) | |

[Build the searchable website and playground](../README.md#read-the-docs-offline) or read these pages directly in your checkout.
