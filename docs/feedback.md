# Development evidence

A passing check settles a type question. It cannot tell us whether the app charged the right amount. Track the user-visible outcome separately. This optional study works offline with Node 24. Use the same pinned Cork checkout or installed binary throughout a task.

The experimental [contribution workflow](contribute.md) reduces a stopped session to a separate, restricted format. The [Feedback Privacy Charter](privacy.md) explains what stays local. No submission is required.

## Start one task

Get the application's permission first. Choose random study aliases, stable across worktrees for the same project. Agree on complexity before starting. For example, use low for a single pure rule, medium for a module boundary and high for a workflow with several systems. Start a new session for each agent and task.

~~~sh
cork feedback start project-47 task-13 agent-6 medium 30
~~~

Copy the printed export line into that agent's shell. For automation, start with `--json` and set the child's `CORK_FEEDBACK_SESSION` to the returned session field. Pass it only to participating tools. Run MCP or LSP in a dedicated workspace with that environment. Restart long-lived servers for a new task. A session follows the process environment across directories. Omit the variable to disable instrumentation. Use `--synthetic` at start for simulations.

~~~sh
cork feedback status
cork check --suggest --json
cork verify --all --fresh
cork feedback record discovery
cork feedback record --json <<'FINDING'
{
  "category": "diagnostic",
  "topic": "signature-example",
  "intended": "Double a quantity",
  "attempted": "Equation without a signature",
  "observed": "The checker requested a signature",
  "expected": "A worked example in the hint",
  "diagnostics": ["MISSING_SIGNATURE"],
  "workaround": "Read the syntax guide",
  "attempts": 2,
  "impact": "low",
  "reproduction": "double(x) = x + x",
  "improvement": "Show a declaration and equation together",
  "quality": "reproduction",
  "confidence": "high",
  "behaviour": "unknown"
}
FINDING
cork feedback inspect
cork feedback report
cork feedback stop
cork feedback export /private/study/task-13.json
cork feedback inspect /private/study/task-13.json
unset CORK_FEEDBACK_SESSION
~~~

The finding above is illustrative. Record only what happened. Use trusted projects for verification. Choose an existing private directory outside version control. Keep the session ID for subsequent inspection. `stop` prevents further recording even in child tools. The private store defaults to `~/.cork/feedback-v1`. Set `CORK_FEEDBACK_HOME` to a dedicated private directory on a local disk if needed. Expiry defaults to 30 days and accepts 1–3650. Run `cork feedback prune` to remove expired sessions or `cork feedback delete SESSION_ID` to remove one. Expiry stops writes. Cleanup runs on request. Delete separate exports and proposal directories under your own retention policy.

## What to record

Use `cork feedback schema` for JSON Schema definitions of bundle, finding input and proposal. Only category is required for a finding. Use compiler, language, types, library, diagnostic, docs, discovery, tooling, performance, boilerplate, host, misunderstanding, positive, prevented or other. Explain why an adapter remains and what was attempted before choosing it. Record a prevented defect only when you can describe the faulty behaviour and the check that blocked it. Attach event IDs with related. Use anonymous topic, helper and workaroundKey tags agreed across projects. The recorder normalises and hashes those tags. Cost in costMicros is in millionths of a US dollar. Omit unknown numbers. Use minutesLostEstimate for estimates.

Never enter customer information, secrets, proprietary source or raw transcripts. Use invented reproductions and anonymous references. A basic sensitive-text check cannot guarantee safety. Keep shell history clean by using standard input. Default exports strip all narrative fields, including references and reproductions. Only use `export FILE --reviewed` after inspecting every local finding and manually sanitising its text. Review the resulting file again. Hashes, timestamps, rare patterns and version information can identify a project. Hashes are linkable and guessable. Share only with separate approval. No feedback command sends data over the network.

## Recover older evidence

Run in a new session. Supply only authorised, redacted files. Each command returns an archive ID. Keep originals in their approved location.

~~~sh
cork feedback import markdown CORK-FEEDBACK.md
cork feedback import log compiler.log
cork feedback import tests verify.json
cork feedback import session redacted-session.json
~~~

The importer retains a digest, distinct recognised diagnostic mentions, Markdown heading counts or Cork verification JSON status totals. It does not store raw files or infer trial order. For each actionable observation record a finding with retrospective true, quality memory, transcript, reproduction or test, and the archive ID in related. Use references for the original section or commit alias. The timestamp and compiler on an archive describe ingestion. Never backfill a measured duration or compiler version from memory.

## Maintain the evidence set

~~~sh
cork feedback combine merged.json first.json second.json
cork feedback report merged.json
cork feedback report first.json second.json --json
cork feedback propose private-queue proposal.json merged.json
cork feedback backlog private-queue
cork feedback backlog private-queue signature-example
cork feedback advance private-queue signature-example accepted "Reproduced on the baseline"
~~~

Report accepts one or many bundles directly. Combine produces a new text-free bundle. Keep reviewed originals for reproduction. Propose with a stable problem key, actual evidence IDs and all fields in the proposal schema. See the runnable example in `lang/feedback/demo.mjs`. Each proposal starts proposed. Use confirmed with a maintainer's independent defect reproduction or accept a bounded experiment directly with accepted. Use declined with reasons or duplicate with the canonical key. Follow accepted with implemented and a commit, then verified and the regression and trial results. Use reopened for a failed retest, then accepted or declined. Review the history before relying on the state. These are human attestations.

Review severity, independent recurrence and frequency first, then effort, compatibility, time, token cost and evidence quality. Check the smallest appropriate layer in order from instructions to docs, diagnostics, tooling, library, compiler and language. Respect composability, readability, testability and learnability. A complaint can justify an investigation. Require a demonstrated problem and a measurable remedy before changing semantics.

For GitHub, prepare a fresh issue draft using only the public reproduction, expected and actual results, version, acceptance criteria and regression plan. Review it independently and obtain explicit publication approval. Use the normal Issues UI and record the resulting issue number in the local history. Keep the original bundle, project identifiers, internal costs and proposal directory private.

## Run the controls

From the Cork checkout after installing contributor tools, run the following.

~~~sh
node lang/feedback/demo.mjs
node lang/feedback/overhead.mjs
node lang/evaluation/trials/run.mjs controls
~~~

The first command uses two synthetic projects and a temporary queue. Optionally supply an absolute path to a trusted older lang/cork to measure the signature hint before and after. The second compares alternating fresh processes. The third checks paired Cork and TypeScript solutions and known faulty starters. Use the [research guide](../lang/feedback/README.md) for trial isolation, reporting limits and release review.

## Compatibility and verification detail

A proposal can include an assessment with class, impact, evidence, migration, rollback and regression as defined in the [Stability Charter](stability.md). Older proposals remain readable and show as unassessed. The public change record is separate. Do not copy private findings into it.

Ordinary sessions retain the original bundle format. In a new session, use `cork verify --summary --json` to record per-origin counts. A bundle containing these details uses cork.feedback/2. Use a reader from this version or later. Keep the pilot reader and v1 bundles for existing work. Reports accept both versions. The original checksPassed field counts all non-built-in passes, including generated laws. Consult byOrigin for detailed runs and unclassifiedVerificationRuns for historical gaps. Do not infer missing historical splits.
