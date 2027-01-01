# Cork Stability Charter

A faster development cycle should let applications keep their own upgrade schedule. Cork is a preview targeting draft 3. Pin the archive and lockfile or a full source revision. Record the compiler digest from `cork version --json` alongside the Node version. The package version alone cannot distinguish development builds.

## Commitments

1. Protect working programs and the tests that describe them.
2. Let application owners decide when to upgrade. Keep a tested rollback available.
3. Prefer compatible additions and opt-in experiments. Keep ordinary commands, manifest defaults and the `crk` alias working.
4. Require evidence, alternatives and a compatibility assessment before adopting a change.
5. Preserve observable behaviour across supported versions, including ordering, numeric and wire values, failures, resource cleanup, host callbacks and generated public interfaces.
6. Provide migration help, an assessment of affected code and a way to verify and reverse the migration. Automate mechanical edits where feasible.
7. Try guidance, diagnostics, tools and libraries before adding language complexity.
8. Keep experimental features explicitly enabled and independently reversible.
9. Retain historical programs, diagnostic identifiers and defect reproductions. Use sanitised fixtures and run private application comparisons locally.
10. Block a compatible release when a protected check regresses. Record unresolved risks and missing evidence. Correctness comes before performance and release speed.

## What a consumer can rely on today

The preview runs compatibility checks against the historical contracts described below. It does not yet promise lifetime source compatibility. Keep the compiler, generated runtime and bundled standard library together. A maintenance release may change implementation details or diagnostic wording. Stable identifiers keep their meanings. A fix that rejects accepted code or changes its result still needs review, even if the prior behaviour was accidental.

Use a clean copy to compare the old and candidate compilers. Run check, fresh verification, build and independent host and behavioural tests on identical inputs. Compare exported declarations, wire formats, failure cases, adapter obligations and significant call sequences. Review any changes to generated files. Keep the previous compiler and generated tree together for rollback. Do not switch live workloads during comparison.

Development snapshots are for isolated experiments. Preview candidates require the gates below. Before a stable line, freeze the core language and publish a support window, deprecation schedule and migration policy. An incompatible edition needs an explicit design decision and an opt-in migration with the old behaviour available during the support window. These are policy milestones. There are no new manifest keys, automatic upgrades, live release channels or edition switches in this preview.

## Change classes

| Class | Impact | Required treatment |
| --- | --- | --- |
| A | Guidance, documentation or diagnostic explanation | Keep identifiers, remedies and runnable examples aligned. |
| B | Additive library, testing or tooling capability | Test old defaults and new opt-in behaviour independently. |
| C | Compatible compiler or runtime change | Compare supported source, interfaces and behaviour with the pinned baseline. |
| D | Previously accepted programs become invalid | Stop the compatible release path. Document affected consumers, deprecation, migration, verification and rollback. |
| E | Previously accepted programs change meaning | Stop the compatible release path. Require an explicit support decision and isolation of old and new semantics. |

Use the highest applicable class for each change. For mixed work, record each decision separately. A change affecting users needs a new JSON file under `scripts/stability/changes/` on the pull request. Use an array of assessments as in `breaking-preview-3.json`. Prior assessments and frozen fixtures are append-only.

Every new row requires these fields.

| Field | Value |
| --- | --- |
| `class` | One letter from A through E |
| `decision_sections` | An array of distinct positive integers identifying entries in `lang/DECISIONS.md`. Use `[]` when none apply. |
| `rejects_previously_accepted_programs` | Boolean. Set to `true` for newly invalid programs, including rejected host startup. Minimum D. |
| `changes_runtime_behaviour_of_accepted_programs` | Boolean. Set to `true` for a changed result of an accepted program, including a rejected call after startup. Minimum E. |

The gate takes the highest minimum class from all of the following sources.

- Both impact flags and any pinned behavioural probes covering the row.
- Every decision in `scripts/stability/decisions/` whose `assessment` names the row, even if the row omits `decision`.
- Every decision whose `section` appears in `decision_sections`, even when the decision names a different assessment. For example, the host defect decision declares section 61 and class E. Listing §61 requires E even with both flags false and no link in the ledger. Put references that provide context only in `notes`.

A row below its minimum fails unless an approved correction directly supersedes it and reaches that minimum. Each correction must meet the minimum for every row it supersedes. The gate also derives the correction’s own minimum from the same sources, including every decision associated with its own sections.

Include nonempty `impact`, `evidence`, `migration`, `rollback` and `regression` strings. Link a real test. Optional `notes`, these descriptions and ledger prose are documentation only. Wording and citations in prose never set a class or select a decision. Reviewers verify the classification, evidence and migration safety even when both flags are false.

## Review a breaking change

For D and E, a passing gate permits review on the breaking preview path only. It does not certify a compatible upgrade or authorize publication.

1. Add a numbered entry to `lang/DECISIONS.md` and include its number in `decision_sections`. Use a unique top-level heading such as `## 62. Title`. The decision’s JSON fields establish the association. A link for readers is optional.
2. Set `decision` to a lowercase file stem in `scripts/stability/decisions/`. Use letters, digits and hyphens. The separate JSON file must name the same `class`, the exact `assessment` as `file.json#1` (rows start at 1) and the numbered `section`. Include `affected_consumers`, `deprecation`, `migration` with before and after code, `verification`, `rollback`, `approved_by` and `approved_at` with a time zone. Class E also requires `isolation`.
3. Correct an understatement by adding a higher D or E row. Keep the originals. Put the same set of prior row references in a `supersedes` array on both the correction and its decision. For example, the host defect decision covers only `m2-scheduler-defects.json#1`. Omit the array on both sides for a new change. The gate rejects duplicate or missing targets and forward references within a file.

Use the exact heading form `## 62. Title` for every ledger entry. Write section numbers and row positions as positive decimal integers without leading zeros, fractions or exponents. Each assessment and decision filename must use a lowercase ASCII stem made of letters, digits and hyphens followed by `.json`. A row reference such as `breaking-preview-3.json#3` must identify an existing row. Use UTF-8 JSON with unique keys, including after decoding escapes.

The gate checks that every decision has a numbered heading, including decisions that no row selects. It scans raw lines for headings, so a heading in an example also counts. Markdown never sets a class.

Mention a decision file only in its own section. For example, put `[host defect](../scripts/stability/decisions/thrown-null.json)` in §61. The gate checks the decision directory and filenames wherever they occur, including in unused reference definitions, HTML, data URIs, comments and code examples. It normalizes encoded text, case and path separators for this check. A missing decision file or a reference outside its declared section fails even if no assessment cites that section. Ordinary prose about decisions is fine.

Keep assessments, decisions and policy files in the repository as ordinary files under ordinary directories. The gate rejects symbolic links and hard-linked input files. Every `approved_by` must exactly match an entry in `scripts/stability/approvers.json`, including case and spacing. The sole entry is `Daniel Groch (architecture owner)`. Reviewers still verify who approved the change and what the approval covers.

The gate pins the initial allowlist, the complete `scripts/stability/history.json` supplement and `scripts/stability/legacy-manifest.json`. These pins apply even on the pull request that introduces the files. Once present at the base, the files are also protected against edits and deletion. A decision cannot add its own approver, redirect a probe or expand the legacy set. Changing these inputs requires a separate review of the gate itself.

The breaking `0.2.0-preview.3` line separates these decisions from the `0.1.0-preview.3` pin. See the [hidden record](../scripts/stability/decisions/hidden-records.json), [service key](../scripts/stability/decisions/service-keys.json) and [host defect](../scripts/stability/decisions/thrown-null.json) decisions and the [upgrade guide](migration.md#upgrade-to-020-preview3).

## Executable gates

Install the pinned development tools once with `npm ci --ignore-scripts`.

~~~sh
npm run test:compat
npm run test:all
node scripts/stability/check.mjs --base "$(git rev-parse origin/main)"
node lang/evaluation/trials/run.mjs controls
~~~

Use the actual target branch for the base check. It compares committed history up to HEAD. Both gate modes work offline with the target history available locally. The gate emits a JSON report with the candidate digest, changed entries, additions and a verdict for each baseline. A difference or missing contract fails the command. Additions are visible for review. Pull request CI also rejects edits to history or missing change records. Local release packaging runs the contract gate before building archives. Browser and package tests, independent application parity and maintainer review remain separate release requirements.

The gate checks the preview 2 main branch at `5750611dc2ed12ca9f59369f0f12f3f5ff4c7529` and the research pilot separately. The pilot adds the feedback command and its flags. Most entries overlap, so report each baseline separately.

The pilot baseline comes from commit `ce0e59fdd12217c04ad5ebb3ae8be426b6ce1a9e`. It covers the CLI inventory and flags, aliases, library signatures and type visibility, MCP input schemas, six diagnostic probes, generated exports and declaration digest, verification outcomes, host calls, tags and exact integers. Entry counts measure contracts, not application tests. The harness runs a fixed, trusted program in a disposable directory. It does not execute application code, contact providers or fetch old compilers. The declaration digest is intentionally conservative. Formatting-only changes may require review. No finite corpus proves full compatibility.

The additional snapshot at `bcf8df0de2e8af029149b6d3a68e39b5b92ca461` freezes the M1 and M2 behaviour before the version bump. Its flat programs cover hidden record construction and field reads, both mixed service supplies and a Console callback throwing null. Approved decisions never suppress contract differences.

The legacy manifest contains a single `records` array. Each entry has exactly two fields. The `path` must be a unique, full repository-relative path such as `scripts/stability/changes/cycle-01.json`. Only canonical assessment filenames directly under `scripts/stability/changes/` are valid. The `sha256` field gives the SHA-256 digest of the file’s exact bytes as 64 lowercase hexadecimal characters.

All 30 pinned files must be present and unchanged. Their 39 assessments can omit the three structured fields even when the target predates the gate. Both impact flags default to false and the four historical ledger citations still apply.

With `--base`, the gate checks the supplied commit and its merge base with HEAD. If the target has advanced from that commit, it also checks the latest target history shared with HEAD. This keeps files inherited after the recorded base append-only. On GitHub's pull request merge checkout the first parent is the target tip. Elsewhere the gate uses the remote-tracking branch for the pull request target, defaulting to `origin/develop`. Parent order alone cannot identify the target in a local merge.

Without `--base`, the gate uses the merge base of HEAD and that target tip, which is the tip itself when already merged. Outside the manifest, only a row that already lacked all three fields in the checked target history can receive defaults. Its filename, array position and JSON value must match. In an archive without Git history only the manifest can supply defaults. Every new row requires all three fields.

The two earlier snapshots predate the five probes. The supplement records the identical observations from running the probes on both old revisions and identifies those pins by compiler digest. Its coverage comes from the original assessments at `fc34e15`. Both hidden accesses cover the record privacy assessment, both mixed supplies cover the visibility and supply key assessments, and the thrown callback covers the scheduler defect assessment. The gate pins this mapping because the original rows have no structured probe identifiers. A later correction must name the original rows in both the assessment and its decision.

For each baseline, the report lists minimum classes under `probes`. An accepted check or successful startup that now fails requires D. A changed runtime observation, including host calls, returned values or verification results, requires E. For example, both pins returned `Ok(42)` when the Console callback threw null. The candidate rejects the call with `CrkDefect`, so the approved correction for the original scheduler assessment must be E. The gate checks every affected row or its approved correction against the highest applicable minimum. Uncovered changes fail. The supplement is used only for classification. Each frozen snapshot still has to pass its independent contract comparison.

To add a supported reference, first audit the source checkout. The capture command executes that checkout's code. Generate a new file outside the repository, repeat and compare the outputs, review the contracts, then add the snapshot under a new revision name (7 to 40 lowercase hexadecimal digits and `.json`) in `scripts/stability/baselines/`. Retain previous files. Do not capture a failing candidate as a replacement for the expected result.

~~~sh
node scripts/stability/check.mjs --capture /trusted/checkout /private/new-baseline.json
~~~

## Release evidence

Retain the compiler and runtime identities, fixture revisions, comparison report, independent application results, unresolved exceptions, migration instructions and rollback test. Track broken programs, changed public interfaces, unexplained behavioural differences and migration effort. The compatible release target for unexplained regressions is zero. Record unknown migration effort as unknown. Report responsiveness separately as elapsed time from reproduction to a passing compatible fix. Keep raw application evidence private and obtain permission for each external report.
