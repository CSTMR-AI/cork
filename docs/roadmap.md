# Roadmap

Cork is a developer preview. Choose a [checkout](getting-started.md#from-a-checkout) by feature and keep the exact revision. A package version alone cannot distinguish every development build.

## Today

### Released on main

The released line is **0.1.0-preview.2**. It compiles typed Cork to ES modules, TypeScript declarations and a shared JavaScript runtime.

- Functions declare services and typed failures. File modules have explicit exports, hidden representations and import-cycle checks. See the [limits of these checks](guarantees.md), especially for opaque records.
- Verification includes examples, generated laws, shrinking, replay and simulated time.
- The CLI provides structured diagnostics and inspection with `context`, `why`, `explore` and `show`. There’s a language server, a VS Code extension, a read-only MCP server and a browser playground.

### On develop, unreleased

This checkout targets **0.2.0-preview.3**. Changes since the pinned preview include [breaking changes](upgrading.md). Development builds also include opt-in [feedback](feedback.md), verification summaries and the compatibility checks described in the [Stability Charter](stability.md).

“Available today” means you can try the feature in this checkout. Planned items are absent from this build.

### M0 · Conformance suite — Available today

Run `npm run test:conformance` from the repository root to compare compiler outcomes with the pinned cases. The report lists pending cases separately.

### M1 · Nested modules and architecture diffs — Available today

[Organise a module](modules.md) with public and private children, declare dependencies with `uses` and check for cycles. Project checks warn about high fan-in. Compare modules, visibility, exports, representations and dependencies with `cork arch diff`. [Review implementation requirements, manifest changes and equivalent type spellings by hand](modules.md#what-to-review-by-hand).

### M2 · Table ownership — Available today

[Declare a table](tables.md), publish a read-only view and apply migrations in the owner. Declare a transaction over one or more tables owned by that **same module**. The host can supply a database adapter.

### M3 · To-do proof app — Available today

The [examples gallery](examples.md) pairs a working to-do CLI with a strict TypeScript comparison. Try a cycle, an import of a private helper and a direct write outside the owner. Each experiment changes a disposable copy.

### M4 · Currency-typed money and narrow capabilities — Available today

This checkout includes the [Money library](services.md#convert-currencies-explicitly) and optional [service bounds on exports](services.md#limit-the-services-an-export-can-use) from [PR #31](https://github.com/CSTMR-AI/cork/pull/31).

### M5 · Module cards — Available today

[Read a module card](modules.md#read-a-module-card) for a public module or a whole project with `cork card`. Inspect checked interfaces, data, dependencies and capabilities separately from declared checks and commentary. The Billing conformance case pins the entire card.

### M6 · Constant initialization cycles — Available today

This checkout checks [constant initialization](syntax.md#constants-and-equations) through interface implementations and providers. The [migration guide](upgrading.md#constant-initialization-cycles) explains how to break a cycle on the previous pin.

### M7a · Asynchronous PostgreSQL — In progress

[Keep Cork-managed tables in PostgreSQL](tables.md#use-postgresql) through the `pg` package and [handle conflicts and lost connections](tables.md#handle-database-failures) as typed failures. A second driver and ownership of tables that another tool migrates are planned next.

### M8 · HTTP client and request handler — In progress

[Call an HTTP service](http.md) over Node’s built-in `fetch` with typed failures, a list of allowed origins and a test fake. [Answer web requests](requests.md) with a Cork function on plain Node or in a web framework. Both are in this checkout and in no release.

## Later

Other directions include impact queries, a searchable index of policies and types, and typed background jobs. There is no release date for these proposals.

## Proof programme — Planned

The longer-term proof programme proposes reproducing a documented bug at a fixed upstream revision, starting with a slice of Medusa’s refund flow. Compare a Cork implementation with TypeScript using branded types, restricted constructors, lint checks and runtime validation. Measure correct completion, boundary violations and what each implementation misses. The M3 experiments cover a smaller, separate question. They provide no result about refund correctness.

## Follow and contribute

Follow the [issues](https://github.com/CSTMR-AI/cork/issues), [run the contributor checks](../CONTRIBUTING.md) or read the [language decisions](../lang/DECISIONS.md) and [specification](../lang/SPEC.md).
