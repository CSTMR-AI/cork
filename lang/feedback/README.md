# Continuous language improvement

Read the [developer workflow](../../docs/feedback.md) for consent, commands, qualitative records and safe handling. The [specification](../SPEC.md) §12.3 sets the evaluation standard. The [existing workflows](../evaluation/README.md) exercise the product. They cannot measure independent first use.

## Design and boundaries

1. Session choice belongs to the invoking agent. An environment variable works for simultaneous worktrees without changing manifests, Git state, the compiler cache, emitted modules or the read-only MCP tool surface. An editor or shell shared with other tasks needs a separate process. Every invocation belongs to at most one session. Use a private, trusted filesystem and distinct agent sessions. This is best-effort research data, with no accounting or audit guarantee.
2. The outer CLI dispatch observes a command once. The read-only `card` query bypasses event storage. The JSON envelope and plain error paths feed code and suggestion presence to the same sink. Verification hands over classified check counts before formatting. Project recursion emits no extra commands. Watch records its actual cycles. MCP records individual named calls and LSP records supported requests and diagnostic publications. A publication is a view of a buffer and never adds a compilation attempt. Opening the same error in multiple interfaces can increase views. Use affectedCompilations for the compilation metric.
3. The checker and project CLI supply in-memory text for feature counts on check. No source is saved automatically. A session-scoped digest distinguishes snapshots. The lexer counts presence of selected keywords and library names, including foreign. This is an exposure proxy. Shadowing, imported modules, file scope and failed discovery can bias it. An unsuccessful project plan has no feature sample. No inference about an absent tool or unnecessary adapter follows from missing events. Ask the agent to explain its decision.
4. The writer publishes one private JSON file per UUID by same-directory rename. Readers ignore temporary files. Events are immutable by convention. An interrupted command can leave no event, and a concurrent snapshot can miss in-flight writes. Stop after work has quiesced. Storage failure cannot turn a failed build into a pass or make a successful build fail. Check status and inspect periodically. Every event includes the package version, compiler digest from the verifier, Node and platform. Restart servers after tool updates. The compiler digest excludes research, editor and agent modules. Pin the Git revision and guide revision separately for experiments.
5. The local Node implementation uses built-in files, clocks and processes. It can inspect evidence even when the current compiler fails to build a program. Research never participates in type inference, code generation or the benchmark oracle. Cork is used for executable task solutions. Consider moving pure aggregation to Cork once a versioned standalone analysis build can be reproduced without a dependency on the compiler being evaluated.

## Contracts and interpretation

Run `node lang/cork feedback schema --json` to export the closed schemas from schema.mjs and proposals.mjs. Events reside under bundle.properties.events.items. The original bundle is cork.feedback/1. Opt-in verification detail uses cork.feedback/2 and the detailedBundle schema. Reject unknown fields and versions. Preserve the original and write a new explicit conversion for each incompatible revision. Record old code meanings alongside a migration. Combine only comparable definitions. Importing a reviewed and a stripped copy with the same ID and different contents fails explicitly. Keep one representation per analysis.

| Evidence | Interpretation |
| --- | --- |
| observed | A tool emitted a status, diagnostic code, hint or edit availability, timing or check result. A generated hint need not have been read. |
| archive | A digest and selected facts extracted from an authorised file. Mention counts cannot reconstruct invocations. |
| reported | Agent account with optional confidence, quality, links, costs and behaviour. Claims of prevention need independent review. |
| derived | Report aggregates and transitions with input UUIDs. Event count, unique projects and sessions remain separate. |
| estimate | minutesLostEstimate and preassigned complexity. Keep estimates separate from clocks and measured token usage. |
| hypothesis and recommendation | Proposal hypothesis, chosen layer, solution and alternatives. |
| confirmed | Maintainer attestation in proposal history with an independent reproduction. Verified means the recorded acceptance gate was reviewed. |

Report sorts by completion time then ID. Tied adjacent timestamps do not establish order. A transition joins the previous check, build or verification within a session, compiler, interface, operation and target fingerprint. It cannot identify an individual occurrence of the same code or prove an edit caused the change. Different flags, a changed scope or a different error may obscure an earlier error. Separate next-command success, skipped checks, application checks, built-ins, agent behaviour and judge results. Count projects by alias and ensure collaborators use one alias per independent project. Do not add overlapping feature or tag groups together.

Compare failed runs per compilation within a task and complexity band. Use lineExposures for repeated checked lines, including blank lines. The per-thousand metric divides runs emitting diagnostics on measured checks by line exposure and multiplies by 1000. Unmeasured runs have no line denominator. Durations include the command path and collection callbacks, excluding CLI startup and final persistence. For each release, freeze the inputs and report JSON, compare like task and complexity groups on adjacent compiler digests, inspect sequences and review the underlying event IDs. Report missing data, especially failed plans. Reproduce before attributing an observed difference to a release.

## Independent trials

The public tasks are synthetic controls based on Cork's shopping, wire and host examples. Transition exercises debugging, preservation, feature addition and module refactoring. Wire exercises decoding, transformation, encoding and malformed input. Quote exercises asynchronous host calls and prohibited interactions. Use executable laws, simulated time and typed failure workflows in the existing regression suite as complementary coverage. Public controls cannot be used for an unseen-task claim.

Use Node 24 and the pinned TypeScript installation. From the repository root run the following on the evaluator machine.

~~~sh
runner=lang/evaluation/trials/run.mjs
node "$runner" controls
node "$runner" prepare /tmp/participant transition cork
node "$runner" score metadata.json /private/first /private/final > trial.json
node "$runner" compare trial.json repeat.json > comparison.json
~~~

Prepare takes a fresh directory, task (transition, wire, quote) and language (cork, ts). Give only its contents and the assigned tools to the implementation agent. A separate controller enforces equal time and token limits, saves the first submitted snapshot before feedback and the final snapshot, and writes metadata from its own logs. Keep the oracle, benchmark checkout and previous results inaccessible. Score copies flat .crk or .ts files into disposable directories. Cork builds Main.crk and TypeScript strictly checks Main.ts before Node executes it. The shared judge checks outputs and interactions. Each subprocess has a 30 second watchdog. Score executes candidate code. A temporary directory does not provide isolation. Use trusted controls or a disposable offline sandbox with no credentials. Review prohibited operations and test weakening separately. Disqualify violations even when the judge passed.

Example metadata for a synthetic harness test follows. Replace all values with measurements for a study.

~~~json
{"trial":"control-01","task":"transition","language":"cork","model":"synthetic-control","instructions":"guide-9","tools":"cli","timeBudgetMs":60000,"tokenBudget":4000,"elapsedMs":1000,"tokens":100}
~~~

Use an exact model snapshot and tool and instruction digests. Optional metrics include contextTokens, costMicros, toolCalls, compilerCalls, repairAttempts, firstWorkingMs, verifiedMs, defectsIntroduced, defectsPrevented, unnecessaryHostLines and blinded maintainability (low, medium, high). Omit missing metrics. Missing tokens make budget success unknown. The output records build and judge timing, snapshot, runtime, compiler, suite and harness identities. Set CORK_TRIAL_CLI or CORK_TRIAL_TSC to absolute trusted entry points to compare versions. CORK_TRIAL_SUITE selects a private evaluator module with the same tasks export as tasks.mjs. A custom pure task can set entry to its exported function name and put expected results last in each case. Never install private tasks into the package.

Block by task and budgets. Randomise the order of model, tool, instruction and language conditions within blocks. Run independent fresh repetitions, freeze the planned sample size and use distinct trial IDs. The condition tuple contains task, time and token budgets, harness, Node, language, compiler digest and version, tools, instructions and model. Compare correctWithinBudget and regressions first. Check firstCorrect independently of firstCompiled. Report uncertainty across tasks and model families before making general claims. Only consider elapsed time and compute savings after behavioural fidelity and defect outcomes meet the preregistered threshold. Keep the individual JSON results for review. No paid model invocation is part of CI.

## Reproduce the initial change

From the project root with baseline commit 5750611 available, run the following.

~~~sh
old=$(mktemp -d)
git archive 5750611 lang docs package.json | tar -x -C "$old"
node lang/feedback/demo.mjs "$old/lang/cork"
node --test --test-isolation=none lang/feedback/*.test.mjs
node lang/feedback/overhead.mjs
~~~

The two synthetic projects repeat a missing signature. The old diagnostic suggested adding a declaration. The revision includes a concrete declaration and equation. The demo checks example presence against both binaries, applies a scripted correction, runs check and fresh verification, merges exports and tracks a proposal to verified. The observed example count changed from 0/2 to 2/2. Both corrected programs checked and passed their application checks. No behavioural intent or independent agent benefit was measured. Use the replay for plumbing and wording regression only. Its temporary queue is removed at exit. Retain approved real bundles, queue history, version pins, changed tests and matched trial results together in a private release directory.

A local Node 24.19.0 Linux probe on examples/preview.crk used 12 fresh processes per condition after one warm-up pair, alternating order. Median wall time was 134.27 ms disabled and 138.24 ms enabled, a 3.97 ms difference. The ranges overlapped (111–172 and 119–193 ms). Repeat on representative larger projects and servers before setting a performance budget.

## Priorities for the next release

1. Collect authorised field sessions and establish observation coverage. Reconcile alias allocation, review privacy, record trial omissions and test deletion at each participating site. Add finer project failure exposure and matched check identities before drawing conclusions about recurrence.
2. Build the independent 30–50 unseen tasks required by §12.3 with blind review, typed service failures, scheduling and cancellation. Run repeated matched trials across model families. Add uncertainty intervals and an independently enforced resource controller.
3. Compare candidate changes on field reproductions and held-out tasks. Add release-specific diagnostic mappings, explicit project version comparisons and server overhead budgets. Retain negative results and reopen proposals when the target outcome regresses.
4. Evaluate richer private importers and optional reviewed issue drafting only if the current manual workflow loses important evidence. Require a demonstrated need before adding language features or source capture.
