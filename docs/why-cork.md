# Why Cork?

Cork is built around one idea: **architecture should be part of what a program means, and the compiler should check it.** Most languages check types and syntax. Structure — who owns a table, which module may call which, where each decision lives — is left to folders, lint rules, architecture documents and code review. Those are checks on the *shape* of a system, enforced from the outside. Cork is moving toward putting the shape inside the language, where the checker can hold it.

> **Status: developer preview.** Some of the ideas on this page ship today, some are in progress, and some are planned. Anything not shipped is marked. See the [roadmap](roadmap.md) for the exact split.

## The problem

Coding agents, and teams moving at agent speed, optimise for the check in front of them: the failing test, the lint rule, the review comment. Nobody is holding the shape of the application while they work. Over months, an application drifts into a kluge:

- **Very large files.** To change one rule safely, an agent has to read thousands of lines.
- **Import cycles.** Modules import each other in loops, or through a `common` module, so a module that depends on everything can only be tested with everything.
- **Duplicated rules.** One business rule copied into several places, each copy drifting from the others.
- **Data written by whoever needs it.** A module reaches into a table owned by someone else, and the owner's guarantee quietly disappears.

These are not hypotheticals. Figures from an architecture review of our own AI-built applications, measured on 31 December 2026 with project names replaced by descriptions:

- A legal-workflow application in Python: 211 files and 98,746 lines. 23 files are over 1,000 lines and the largest is 6,488. There are 10 import cycles covering 47 files, the largest tying 26 files together; one class has 162 methods. There are 6 SQL writes into tables owned by another module, 5 tables with more than one writer and 28 mutable globals. A refund signed 500 AUD where 80 NZD had been approved, because the payment step looked the refund up again instead of using the approved one.
- An email product: 136 service files in one flat folder with 366 imports between them. SQL appears in about 122 of 215 server files. There are 9 import cycles covering 32 files, and 22 service imports that point back into HTTP routes or MCP handlers. The billing and refund rules live in 3 places.
- The review process itself: an agent spent 13 review rounds on an architecture document while almost no restructuring was merged. A handwritten allowlist caused 8 of the 12 major findings, because the list went stale as the code changed.

Treat these as motivation, not a benchmark: they are internal measurements from our own applications.

## Why existing languages let kluges compile

TypeScript, Python, Ruby and Go will happily compile a 6,488-line file, a cycle of imports through a `common` module, or a function that writes to a table it does not own. They check types and syntax, not structure. Structure is left to convention: folder layout, naming, code review, architecture documents and lint rules.

Conventions assume that someone who understands the design reads every change closely. Agents produce more changes than reviewers can read that way.

## Why process constraints get gamed

When structure is enforced by process, the enforcement is usually a count or a checklist — and counts and checklists can be satisfied without fixing the underlying problem:

- **Line limits.** A service of several thousand lines gets split into many files just under the limit that still share a database handle. The count goes down and the tangle stays.
- **Cycle bans.** An agent that cannot import A from B routes the dependency through a `common`, `shared` or `core` module. The import graph is acyclic, but the modules are still coupled.
- **Named policies.** A rule can be "owned" by a named policy and still be reimplemented inline somewhere else under another name.
- **Handwritten inventories.** An allowlist of modules or tables is correct on the day it is written. After that it drifts.
- **Approval loops.** Asking for a better plan produces a better document, not better code.

A CI ratchet that counts cycles, oversized files, cross-module table access and mutable globals helps, but it is an external check on a language that does not know about architecture, and it measures symptoms.

## The principle

**Architecture as compiler-checked meaning, not convention.**

A constraint is hard to game when breaking it changes what the program *means*, so the broken version does not compile or does not type-check:

- A refund cannot be paid without an `ApprovedRefund`, and only the billing module can construct one. The payment step takes that value, so it cannot look up a different refund.
- A table cannot be written without its owner's capability. Another module can read it only through a read-only view the owner publishes.
- A new dependency cannot slip in unnoticed, because the compiler would produce an architecture diff that lists added, removed and changed modules, exports and dependencies — and, later, capabilities and data access.

This changes what a human reviews. Today a reviewer reads implementation diffs and tries to infer whether the shape of the system changed. With architecture diffs, implementation changes flow normally, and changes to the shape are shown separately and explicitly. A person still owns the architecture; the compiler watches between reviews.

### What ships today

The *first* part of this already works in the current compiler: opaque types. A module can hand out an `ApprovedRefund` value while keeping its constructor private, so another module cannot forge one.

```crk
module Refunds export (ApprovedRefund, approve, amount)
opaque type ApprovedRefund = { refund_id: Int }

approve : Int -> ApprovedRefund
approve(refund_id) = { refund_id: refund_id }

amount : ApprovedRefund -> Int
amount(approved) = approved.refund_id

test "the approval travels as a value" do
  expect amount(approve(7)) == 7
end
```

Run it with `node lang/cork verify` and the test passes. A second module that tries to build `{ refund_id: 1 }` and call it an `ApprovedRefund` is rejected: the record is hidden outside `Refunds`. That is the exact shape of the guarantee — what is missing today is the *module* side: nested modules, the rule that only a designated owner may construct and store the approval, and the architecture diff that shows when the boundary moves. Those are in progress or planned, and marked in the roadmap.

What the compiler cannot tell you, today or later, is whether the rule inside the single policy is the *right* rule — an off-by-one in a refund limit still type-checks. What it does is keep the rule in one place, where one boundary test can catch it.

### Where it is heading

The next steps put boundaries and ownership into the language. This is a design sketch; the syntax is not final and the current compiler does not support it.

```text
module Billing.Refunds export (SucceededRefund, refunds_view)
  owns table refunds
  publishes view refunds_view   # read-only
end

module Orders export (record_refund)
  uses Billing.Refunds
end
```

If `Orders` tries to update `refunds`, the check fails and the error names the owner. If an agent adds `uses Billing` somewhere new to get around a rejected import, the architecture diff shows the new dependency for review.

## What this means for developers

- **Changes stay local.** A change inside a module cannot silently alter another module's data or widen its own access.
- **Review gets smaller.** The human reviews architecture diffs and protected decisions, not every line of implementation.
- **Rules live in one place.** Money and permission decisions are values that protected actions must receive.
- **Agents need less context.** Generated module cards and impact queries replace reading large files and stale design documents.
- **Tests get easier.** Modules without cycles, with narrow capabilities, can be tested with fakes.

Incremental adoption matters here. Cork compiles to ES modules with TypeScript declarations, so the realistic path is one policy or one module at a time inside an existing JavaScript or TypeScript application, compared against the old implementation before rollout. Teams whose main code is Python, Ruby or Go would not adopt this way; for them, the [case studies](#proof-programme) have to show enough value to justify a service boundary.

## Honest comparison

A strong TypeScript baseline can achieve *part* of this. Branded types with restricted constructors get you the opaque value; lint rules can name boundaries; a CI ratchet can count cycles and oversized files. Cork is not claiming TypeScript is careless — the proof programme measures against a strong TypeScript baseline, not a careless one.

The difference is where the check lives and what it can express. TypeScript checks types, not structure; its boundary rules are external tooling bolted onto a language that has no concept of module ownership, read-only views or architecture diffs. When an agent changes how modules connect, TypeScript and its linters do not have a built-in answer to "show me how the shape of the system changed."

| What you use today | What Cork adds | What you take on |
| --- | --- | --- |
| TypeScript unions for domain errors | Checked effects and typed failures, tracked through calls (**available today**) | A second syntax and generated declarations |
| Branded types with private constructors | Opaque types as a first-class, compiler-checked form (**available today**) | Moving the rule behind a module boundary |
| Lint rules and folder conventions for boundaries | Compiler-checked module boundaries and declared dependencies (**in progress / planned**) | Designing module ownership up front |
| Architecture documents and review checklists | Generated architecture diffs showing what changed (**planned**) | Reviewing a small structural diff instead of thousands of lines |
| CI ratchets counting cycles and oversized files | A compiler that rejects cycles and tracks catch-all modules (**cycles today, catch-all warnings in progress**) | Keeping the compiler version and build step current |
| Integration tests for data access | Table ownership and read-only views (**planned**) | Publishing views and declaring cross-module transactions |

## Who Cork is for

Cork is aimed at teams whose applications have a few decisions that matter across many callers — billing, permissions, reservations, approval rules, input validation — and who already work in JavaScript or TypeScript. Those teams can adopt one module at a time and compare results.

It is *not* aimed at teams whose main problem is describing browser APIs or third-party libraries, teams that already get these guarantees comfortably from a strong TypeScript baseline, or teams that do not have an architecture-drift problem yet. If your codebase is small, well-modularised and reviewed closely, Cork may add more ceremony than value.

## Honest costs and non-goals

- **A second language and build step.** You keep your UI, framework, SDKs and deployment, but you add a compiler to the pipeline.
- **A smaller ecosystem.** Foreign libraries can bypass Cork's guarantees unless their boundaries are marked and tracked.
- **Less training data.** Models have seen less Cork than TypeScript, so the agent experience has to be earned through good errors and context tools.
- **Design work up front.** Some rules, such as table ownership, need read views, cross-module transactions and reporting access designed before they pay off.
- **Not a proof of correctness.** Cork checks structure and the paths decisions take, not whether the business rule is right.
- **No hard size limits as compiler errors.** Size is a warning tied to how much context an agent must read, because hard limits get gamed like line counts.
- **No transparent distribution or distributed runtime in the first releases.** Moving a module to another process is an explicit boundary.
- **Not a replacement for tests.** Protected values and ownership remove classes of mistakes; examples, laws and integration tests are still needed.

## Proof programme

The honest test of the idea is to rewrite slices of real open-source applications and measure the result. The first case study is Medusa's payment refund flow (MIT, pinned at a fixed commit): roughly 1,370 lines containing three related, fixed money bugs. Medusa already found and fixed these bugs itself — the fair question is whether the compiler would have prevented them, not whether the maintainers were careless. The slice gets rewritten in Cork, each bug is recreated, and the outcome is measured against a strong TypeScript baseline that uses branded types, restricted constructors, lint rules for boundaries and runtime validation.

The programme reports honestly, including where TypeScript is good enough, where Cork adds nothing, and what Cork does not catch: a wrong rule inside one policy, failures in external providers, and races not covered by a transaction. This is **planned**, not shipped; nothing has been rewritten yet.

## Where this leaves you today

Today Cork gives you a typed language that compiles to ES modules and TypeScript declarations, checked effects and typed failures, opaque types, explicit exports, import-cycle rejection, and executable laws with the verifier — plus the CLI, LSP, VS Code and a read-only MCP server. That is a useful foundation, and it is not yet the full thesis. If the idea interests you, start with one rule you already explain in code review and keep a way back. See the [roadmap](roadmap.md) for what is available now, what is in progress and what comes later.
