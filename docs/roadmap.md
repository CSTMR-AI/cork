# Roadmap

Cork is a developer preview. Choose a [checkout](getting-started.md#from-a-checkout) by feature and keep the exact revision. A package version alone cannot distinguish every development build.

## Released on main

The released line is **0.1.0-preview.2**. It compiles typed Cork to ES modules, TypeScript declarations and a shared JavaScript runtime.

- Functions declare services and typed failures. File modules have explicit exports, hidden representations and import-cycle checks. See the [limits of these checks](guarantees.md), especially for opaque records.
- Verification includes examples, generated laws, shrinking, replay and simulated time.
- The CLI provides structured diagnostics and inspection with `context`, `why`, `explore` and `show`. There’s a language server, a VS Code extension, a read-only MCP server and a browser playground.

## On develop, unreleased

This checkout targets **0.2.0-preview.3**. Changes since the pinned preview include [breaking changes](upgrading.md). Development builds also include opt-in [feedback](feedback.md), verification summaries and the compatibility checks described in the [Stability Charter](stability.md).

### M1 · Nested modules and architecture diffs

[Organise a module](modules.md) with public and private children, declare dependencies with `uses` and check for cycles. Project checks warn about high fan-in. Compare modules, visibility, exports, representations and dependencies with `cork arch diff`.

### M2 · Table ownership

[Declare a table](tables.md), publish a read-only view and apply migrations in the owner. A transaction can span several tables owned by that **same module**. The host can supply a database adapter.

### M3 · To-do proof app

The [examples gallery](examples.md) pairs a working to-do CLI with a strict TypeScript comparison. Try a cycle, an import of a private helper and a direct write outside the owner. Each experiment changes a disposable copy.

## In review

**M4 · Currency-typed money and narrow capabilities.** This checkout includes the [Money library](services.md#convert-currencies-explicitly) and optional [service bounds on exports](services.md#limit-the-services-an-export-can-use) from [PR #31](https://github.com/CSTMR-AI/cork/pull/31).

## Planned

**M5 · Module cards.** The proposed `cork card` would describe a module’s interface, data, dependencies and capabilities, separating checked facts, executable contracts and commentary. The conformance case is pending.

Other directions include impact queries, a searchable index of policies and types, and typed background jobs. There is no release date for these proposals.

## How to test the ideas

The longer-term proof programme proposes reproducing a documented bug at a fixed upstream revision, starting with a slice of Medusa’s refund flow. Compare a Cork implementation with TypeScript using branded types, restricted constructors, lint checks and runtime validation. Measure correct completion, boundary violations and what each implementation misses. The M3 experiments cover a smaller, separate question. They provide no result about refund correctness.

Follow the [issues](https://github.com/CSTMR-AI/cork/issues), [run the contributor checks](../CONTRIBUTING.md) or read the [language decisions](../lang/DECISIONS.md) and [specification](../lang/SPEC.md).
