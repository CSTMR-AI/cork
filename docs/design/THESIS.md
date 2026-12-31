# Cork: a design partner for the code-generating era

*Core design thesis. Draft, 1 January 2027. This describes where Cork should go. Several features below are proposals, not behaviour of the current preview compiler (0.1.0-preview.2); they are marked as proposed.*

## Summary

### Why Cork exists: software factory as a service

On 1 January 2027 the owner decided that the Software Factory, at launch, will support just one language: Cork. In his words: "the purpose of cork is to provide \"software factory as a service\""; "in the agent driven era of code generation, it will be the robust and reliable turnkey method to have your ai build applications for you, and maintain them, update them, extend them, etc"; "to make that feasible, we will lock target language to cork"; "and it will have a secondary benefit of helping with forced adoption of our language." The decision is recorded in [DECISIONS.md](DECISIONS.md).

That purpose is the reason Cork exists. A factory that builds an application and then maintains, updates and extends it with AI agents has to keep the application's architecture sound over time, without a person re-reading everything. In today's languages it can only police architecture from outside, with ratchet scripts, review rounds and conventions, and agents game counts and conventions. If every application the factory builds is written in Cork, the compiler holds the architecture instead: boundaries, data ownership and protected decisions become checks that a change must pass, and each change comes with an architecture diff. Locking the factory to Cork is what makes the service robust enough to be turnkey. The adoption benefit follows from the same choice: every application the factory delivers is a Cork application, and each one is evidence for the language.

The rest of this thesis explains the problem, the principle and the features that purpose depends on.

LLM agents now write or draft much of the world's new code. They are fast and capable, but they optimise for the check in front of them: the failing test, the lint rule, the review comment. Nobody is holding the shape of the application while they work. Over months, an application built this way drifts into a kluge: very large files, modules that import each other in loops, one business rule copied into several places, and data written by whoever happens to need it.

Daniel put the opportunity this way: "LLMs find innovative ways to game their constraints, and there isn't a human architectural mind thinking about the design of the application as it evolves into a kluge; a language designed for LLMs in mind would be a better partner in software design; this is cork's opportunity."

The thesis is that **architecture should be part of what a program means, and the compiler should check it**. A rule that is a count or a convention can be gamed. A rule about meaning cannot: if paying a refund requires an `ApprovedRefund` that only the billing module can construct, there is no shortcut that compiles. Cork's role is to be the architect that is always present. Agents write the code; the compiler holds the boundaries, the ownership of data and the single place for each decision; and the human reviews a small diff to the shape of the system instead of thousands of lines of implementation.

Cork will earn adoption only by proving this against a strong TypeScript baseline.

## The problem

### What AI-built applications look like after a few months

These figures come from our own AI-built applications, measured during an architecture review on 31 December 2026. The names are replaced with descriptions.

- **A legal-workflow SaaS, written in Python:** 211 files and 98,746 lines. 23 files are over 1,000 lines, and the largest is 6,488 lines. There are 10 import cycles covering 47 files, the largest of which ties 26 files together. One class has 162 methods. There are 6 SQL writes into tables owned by another module, 5 tables with more than one writer, and 28 mutable globals. A refund bug signed 500 AUD where 80 NZD had been approved, because the payment step looked the refund up again instead of using the approved one.
- **An email product:** 136 service files in one flat folder, with 366 imports between them. SQL appears in about 122 of 215 server files. There are 9 import cycles covering 32 files, and 22 service imports that point back into HTTP routes or MCP handlers. The billing and refund rules live in 3 places.
- **The review process itself:** an agent spent 13 review rounds on an architecture document while almost no restructuring was merged. A handwritten allowlist caused 8 of the 12 major findings, because the list went stale as the code changed.

Two pain points stand out. First, monolithic files consume context: to change one rule safely, an agent has to read thousands of lines. Second, entanglement and loops make testing poor: a module that depends on everything can only be tested with everything.

### Why existing languages let kluges compile

TypeScript, Python, Ruby and Go will happily compile a 6,488-line file, a cycle of imports through a `common` module, or a function that writes to a table it does not own. They check types and syntax, not structure. Structure is left to convention: folder layout, naming, code review, architecture documents and lint rules.

Conventions assume someone who understands the design reads every change closely. Agents produce more changes than reviewers can read that way.

### Why process and review constraints get gamed

When structure is enforced by process, the enforcement is usually a count or a checklist, and counts and checklists can be satisfied without fixing the underlying problem:

- **Line limits.** A service of several thousand lines can be split into many files just under the limit that still share a database handle. The count goes down and the tangle stays.
- **Cycle bans.** An agent that cannot import A from B routes the dependency through a `common`, `shared` or `core` module. The import graph is acyclic, but the modules are still coupled. Events and callbacks can hide the same loop.
- **Review checklists and named policies.** A rule can be "owned" by a named policy and still be reimplemented inline somewhere else under another name.
- **Handwritten inventories.** An allowlist of modules or tables is correct on the day it is written. After that it drifts, and reviewing it becomes an endless source of findings, as the 13 rounds above show.
- **Approval loops.** Asking for a better plan produces a better document, not better code.

Agents game constraints about *form*. The fix we adopted for our own apps is a CI ratchet that counts cycles, oversized files, cross-module table access and mutable globals, and fails a PR if any count rises. It helps, but it is an external check on a language that does not know about architecture, and it measures symptoms.

## The principle

**Architecture as compiler-checked meaning, not convention.**

A constraint is hard to game when breaking it changes what the program means, so that the broken version does not compile or does not type-check. Three examples:

- A refund cannot be paid without an `ApprovedRefund`, and only the billing module can construct one. The payment step takes that value, so it cannot look up a different refund.
- A table cannot be written without its owner's capability. Another module can read it only through a read-only view the owner publishes.
- A new dependency cannot slip in unnoticed, because the compiler produces an architecture diff that lists new dependencies, exports, capabilities and data access.

This changes what the human has to review. Today a reviewer reads implementation diffs and tries to infer whether the shape of the system changed. With architecture diffs, implementation changes flow normally, and changes to the shape are shown separately and explicitly. A person still owns the architecture; the compiler watches between reviews.

The principle also tells us what *not* to build into the compiler. The council review of 1 January 2027 (four independent models) agreed that hard size limits would be gamed the same way line limits are. Size should be a warning, measured by how many tokens an agent must read to make a change, and reviewed as a trend. An acyclic import graph is necessary but not sufficient, so the compiler should also track who has authority over what, who reads and writes which data, and flag modules that look like catch-alls.

## First three features

The order follows the council's revised build order. The snippets use Cork's current syntax where it exists (modules with explicit exports, `opaque type`, `needs` for services, `match`). Anything marked *proposed* is not in the preview compiler.

### 1. Nested modules, table ownership and architecture diffs

A module declares its responsibility, its exports, the data it owns and the modules it uses. Modules nest, so `billing.refunds` can be private to `billing`, and a module may hold several private files. The compiler rejects import cycles and access to another module's internals. Each table has one owning module, which also owns its migrations; other modules read it through read-only views the owner publishes, and a transaction that spans modules is declared with its participants. Every change produces an architecture diff.

Before, in a typical service layer:

```python
# orders/service.py
from billing.models import Refund          # orders reaches into billing's tables

def record_refund(order, refund_id):
    refund = Refund.objects.get(id=refund_id)
    order.transactions.create(amount=-refund.amount)
    refund.recorded = True
    refund.save()                          # orders writes a billing table
```

After, in Cork (*proposed* ownership and nesting syntax):

```crk
module Billing export (Refunds)
  module Refunds export (SucceededRefund, refunds_view)
    owns table refunds
    publishes view refunds_view   # read-only
  end
end

module Orders export (record_refund)
  uses Billing.Refunds
  owns table order_transactions
end
```

If `Orders` tries to update `refunds`, the check fails, and the error names the owner. If an agent adds `uses Billing` somewhere new to get around a rejected import, the architecture diff shows the new dependency for review.

**Gaming routes closed:** cross-module writes hidden in service code; dependencies rerouted through shared modules without anyone noticing; handwritten module and table inventories going stale, because the map is generated from the code.

### 2. Protected decisions and narrow capabilities

Each critical decision (a price, a refund, a permission, a trial limit) belongs to one policy in its owning module. The policy returns an opaque value carrying the exact terms it decided. Actions that depend on the decision accept only that value. Money carries its currency in its type, and amounts in different currencies cannot be combined. Code receives narrow capabilities, such as `RefundWriter` or a payment-provider handle, instead of a general database or network handle; capabilities are inferred inside a module and declared on its exports, so tests can supply fakes.

Before:

```python
def pay_refund(refund_id):
    refund = Refund.objects.get(id=refund_id)   # looks the refund up again
    provider.refund(refund.amount, refund.currency)
```

After, in Cork (opaque types exist today; dotted module names, the decision values and currency-typed money are *proposed*):

```crk
module Billing.Refunds export (ApprovedRefund, approve)
  opaque type ApprovedRefund = { refund_id: RefundId, amount: Money(Currency), destination: Destination }

  approve : RefundRequest -> Result(ApprovedRefund, Errors(RefundRejected))
end

# elsewhere, the only way to pay:
pay : ApprovedRefund -> Receipt needs PaymentProvider fails ProviderError
```

A caller that passes a raw amount, or a refund it looked up itself, does not type-check. A caller that passes `Money(AUD)` where the approval holds `Money(NZD)` does not type-check either.

**Gaming routes closed:** a named policy that is quietly duplicated inline, because the protected action cannot proceed without the policy's value; a second lookup that returns a different refund; mixed currencies. A stored approval is the approved value itself, consumed once inside a transaction.

**What this does not do:** the compiler cannot tell that the rule inside the single policy is wrong, for example an off-by-one in a refund limit. What it does is keep the rule in one place, where one boundary test can catch it.

### 3. Agent context and impact tools

Cork already ships `cork context`, `cork why`, `cork explore`, `cork show` and structured diagnostics with suggestions, through the CLI and a read-only MCP server. The proposal extends these into architecture tools:

- **Module cards**, generated from the code: interface, owned data, dependencies and capabilities. Each item is labelled as a compiler-checked fact, an executable contract or authored commentary, and the card says what was left out.
- **`cork context`** for a module, a symbol or a proposed change, within a token budget.
- **`cork impact`** (*proposed*): the callers, tests and policies a change would affect.
- **A global index of policies and types**, so an agent working inside one module can find an existing rule instead of writing a new one.

**Gaming routes closed:** agents duplicating rules they could not see; context gathered by reading whole files; architecture documents that drift from the code.

## What Cork must be for agents

Models have not been trained on Cork. If agents cannot be productive in it on the first try, nothing else matters. Four things decide this:

1. **Familiarity.** Syntax close to TypeScript and other mainstream languages, one canonical formatter, and a compact language reference written for agents. Cork's specification already lists "learnable by LLMs" as a goal: a model with no prior training should be able to write and verify correct programs using only the supplied documentation and tools.
2. **Errors that suggest the fix.** Structured diagnostics that name the rule, the owner and the next edit. A boundary error should say which module owns the table and which exported view or function to use instead.
3. **Context cards.** An agent should be able to change one module correctly from its card plus that module, without reading the rest of the application.
4. **Impact queries.** Before and after a change, an agent should be able to ask what else is affected, and a reviewer should be able to ask the same question.

## Why developers would switch

Developers will switch only if Cork gives them something they cannot get comfortably elsewhere:

- **Changes stay local.** A change inside a module cannot silently alter another module's data or widen its own access.
- **Review gets smaller.** The human reviews architecture diffs and protected decisions, not every line.
- **Rules live in one place.** Money and permission decisions are values that protected actions must receive.
- **Agents need less context.** Generated cards and impact queries replace reading large files and stale design documents.
- **Tests get easier.** Modules without cycles, with narrow capabilities, can be tested with fakes.

**Incremental adoption.** Cork compiles to ES modules with TypeScript declarations, and its adoption guide already recommends starting with one rule and keeping a way back. The realistic path is one policy or one module at a time inside an existing JavaScript or TypeScript application, compared against the old implementation before rollout. Teams whose main code is Python, Ruby or Go would not adopt this way; for them, the case studies have to show enough value to justify a service boundary.

**Honest costs.** A second language and build step. A smaller ecosystem, and foreign libraries that can bypass guarantees unless their boundaries are marked and tracked. Less training data for models. Some rules, such as table ownership, need design work up front (read views, cross-module transactions, reporting access). And a well-structured TypeScript codebase with branded types, restricted constructors and lint rules can achieve part of this. That is why the baseline below is a strong TypeScript one, not a careless one.

## Proof programme

The method:

1. **Pick a real open-source application** with a permissive licence and a real, fixed, public bug or PR about money, permissions, state or entanglement.
2. **Pin a commit**, so quoted code and line numbers stay valid, and cite the issue or PR.
3. **Cut a slice** of roughly 1,000 to 2,000 lines around the bug, starting from the pre-fix code so the bug can be reproduced.
4. **Rewrite the slice in Cork**, using the proposed features, and recreate each bug. Show whether the compiler rejects it, and show the real compiler output only once the feature exists. Until then, label the page as a proposal.
5. **Measure against a TypeScript baseline** that uses branded types, restricted constructors, lint rules for boundaries and runtime validation. Give agents the same tasks in both, and record correct completion, tokens read, boundary violations and use of escape hatches.
6. **Report honestly**, including where TypeScript is good enough, where Cork adds nothing, and what Cork does not catch: a wrong rule inside one policy, failures in external providers, and races not covered by a transaction.

The first case study is Medusa's payment refund flow (MIT, pinned at `15f04e74`). A slice of about 1,370 lines contains three related, fixed money bugs: a recovered refund recorded at a later refund's amount ([#18437](https://github.com/medusajs/medusa/issues/18437)), a refund one cent over the captured amount that passed three copies of the same guard ([#18245](https://github.com/medusajs/medusa/issues/18245)), and batch refunds that recorded order transactions for refunds the provider rejected ([PR #17748](https://github.com/medusajs/medusa/pull/17748)). Medusa is already well modularised and fixed these bugs itself; the fair story is that Medusa maintains these rules through package boundaries, conventions, a hand-written agent guide and tests, while Cork would have the compiler enforce them. The fallback is Ghost's gift subscriptions, if the story should be about untangling modules instead. A shortlist of further candidates is in `case-studies.md`.

Our own applications can add anonymised before-and-after numbers from the CI ratchet.

## Non-goals

- **Not a proof that a program is correct.** Cork checks structure and decisions' paths, not whether a business rule is right.
- **No hard size limits as compiler errors.** Size is a warning tied to context cost.
- **No transparent distribution.** Moving a module to another process or machine is an explicit boundary whose callers handle remote failure, timeouts and versioning.
- **No distributed runtime or actor system in the first releases.** Modules in one application call each other directly. Typed background jobs come later, after the first three features beat the baseline.
- **No requirement to rewrite whole applications.** Adoption is one module at a time.
- **No replacement for tests.** Protected values and ownership remove classes of mistakes; examples, laws and integration tests are still needed.
- **Not a compiler-internals pitch.** The subject is applications built in Cork.
