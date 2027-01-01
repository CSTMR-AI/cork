# Roadmap

This page describes the **0.1.0-preview.3 integration build**. Earlier builds can share the same version. Check the compiler digest with `cork version --json` and review the [upgrade notes](migration.md#evaluate-preview-3) before changing your pin.

**Status key**

| Label | Meaning |
| --- | --- |
| **Available today** | You can run it in this build. |
| **Planned** | A design direction. Details and syntax may change. |

## Today

- **Typed language to ES modules.** Cork compiles to ES modules with TypeScript declarations and a shared JavaScript runtime.
- **Checked effects and typed failures.** A function declares the services it `needs` and the failures it `fails`; the checker follows both through calls, branches and effectful blocks.
- **Opaque types.** A module can export a type while keeping its constructor private. See the [error decoding exception](#known-limits).
- **Explicit module exports.** Importing an unexported name from another module is rejected.
- **Import-cycle rejection.** Flat file-module import cycles are rejected.
- **Laws and property tests.** The verifier runs tests, laws with generated inputs, shrinking and replay, and a simulated clock.
- **Context and inspection tools.** `cork context`, `cork why`, `cork explore` and `cork show` map callers, dependencies, imports, exports, services and checks.
- **Structured diagnostics.** Errors carry suggestions and `--json` output for tools.
- **Developer tooling.** CLI, LSP and VS Code extension, and a read-only MCP server for coding agents.
- **Playground.** A browser-based checker that runs the real compiler client-side.

### M0 · Conformance suite — **Available today**

Run `npm run test:conformance` from a checkout. The suite compares compiler results with pinned outcomes and reports pending cases and known gaps separately.

### M1 · Nested modules and architecture diffs — **Available today**

- **Nested modules.** Modules can contain private inner modules, so a team can hide internals without moving them to another repository.
- **Private inner modules.** An inner module that is not exported cannot be imported from outside its parent.
- **Cycle rejection across nesting.** Import cycles involving nested modules are rejected.
- **Declared dependencies (`uses`).** When a module declares its dependencies, an undeclared cross-module import is rejected.
- **High fan-in warning.** A project check flags modules with many dependants.
- **`cork arch diff --base REF`.** Compare modules, visibility, exports and dependencies against a Git revision. Both snapshots must resolve. See the [module guide](language.md#share-a-module) and [known limits](#known-limits).

### M2 · Table ownership — **Available today**

- **Owned tables and owner migrations.** The module declaring `owns table` controls writes and migrations.
- **Read-only views.** The owner can export a view with `publishes view`. A direct write from another module fails and the diagnostic names the owner.
- **Declared transactions.** List the local tables a transaction touches. A failure escaping the block rolls back its writes. Try the [simulated store](services.md#give-one-module-permission-to-write).

## Known limits

- Opaque records block direct construction and field access outside their defining module. A consumer can still construct one by [decoding an error payload (#9)](https://github.com/CSTMR-AI/cork/issues/9).
- `cork arch diff` can miss [changes to public interface implementation requirements (#10)](https://github.com/CSTMR-AI/cork/issues/10). After a manifest source change it uses the [working tree’s source directory for the base revision (#11)](https://github.com/CSTMR-AI/cork/issues/11).
- Review reported changes to [equivalent built-in `Errors` and `Fn` spellings (#17)](https://github.com/CSTMR-AI/cork/issues/17) and [reordered or repeated error-union members (#18)](https://github.com/CSTMR-AI/cork/issues/18). These can appear even when the types mean the same thing.

## Next

### M3 · To-do proof app — **Planned**

A small to-do application that exercises the M1 nested-module and M2 owned-table guarantees together, so the guarantees can be demonstrated end to end rather than only in isolation.

## Later

### M4 · Currency-typed money and narrow capabilities — **Planned**

- **`Money(Currency)`.** Money carries its currency in its type; amounts in different currencies cannot be combined.
- **Narrow capabilities on exports.** Code receives capabilities such as a refund writer or a payment-provider handle instead of a general database or network handle. Capabilities are inferred inside a module and declared on its exports, so tests can supply fakes.

### M5 · Module cards (`cork card`) — **Planned**

A generated card for a module: its interface, owned data, dependencies and capabilities. Each item is labelled as a compiler-checked fact, an executable contract or authored commentary, and the card says what was left out.

### Impact queries and a global index — **Planned**

- **`cork impact`.** Before and after a change, ask what callers, tests and policies are affected — for an agent and for a reviewer.
- **Global index of policies and types.** An agent working inside one module can find an existing rule instead of writing a new one.
- **Typed background jobs.** After the first three features prove themselves, typed jobs that respect module boundaries.

## Proof programme — **Planned**

The roadmap earns adoption only by proving the idea against a strong TypeScript baseline. The plan:

1. Pick a real open-source application with a permissive licence and a real, fixed, public bug or pull request about money, permissions, state or entanglement.
2. Pin a commit, so quoted code and line numbers stay valid, and cite the issue or pull request.
3. Cut a slice of roughly 1,000 to 2,000 lines around the bug, starting from the pre-fix code so the bug can be reproduced.
4. Rewrite the slice in Cork using the planned features, and recreate each bug. Show real compiler output only once the feature exists; until then the page is labelled as a proposal.
5. Measure against a TypeScript baseline that uses branded types, restricted constructors, lint rules for boundaries and runtime validation. Give agents the same tasks in both, and record correct completion, tokens read, boundary violations and use of escape hatches.
6. Report honestly, including where TypeScript is good enough, where Cork adds nothing, and what Cork does not catch.

The first case study is **Medusa's payment refund flow** (MIT, pinned at a fixed commit): roughly 1,370 lines containing three related, fixed money bugs — a recovered refund recorded at a later refund's amount, a refund one cent over the captured amount that passed three copies of the same guard, and batch refunds that recorded order transactions for refunds the provider rejected. Medusa already fixed these itself; the fair story is that Medusa maintains these rules through package boundaries, conventions, an agent guide and tests, while Cork would have the compiler enforce them.

Nothing in this programme has been rewritten yet. It is research and direction, not a claim about shipped behaviour.

## Follow and contribute

- Star or watch [the repository](https://github.com/CSTMR-AI/cork) and discuss ideas in the [issues](https://github.com/CSTMR-AI/cork/issues).
- Read [CONTRIBUTING](../CONTRIBUTING.md) to run the tests and find a first change.
- Start with the [getting-started guide](getting-started.md) or the [adoption guide](adoption.md) to try what exists today.
- The design rationale for the language lives in the [decisions](../lang/DECISIONS.md) and the [specification](../lang/SPEC.md).
