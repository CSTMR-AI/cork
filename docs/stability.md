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

Use the highest applicable class for each change. For mixed work, record each decision separately. A change affecting users needs a new JSON file under `scripts/stability/changes/` on the pull request. Use the array in `cycle-01.json` as the format. Include class, impact, evidence, migration, rollback and regression. Link a real test. Prior assessments and frozen fixtures are append-only. Maintain a separate compatibility decision for a proposed D or E change. Neither a new baseline nor a passing benchmark waives a failure. Human review must verify the class, the supporting evidence and migration safety.

## Review a breaking change

For D and E, a passing gate permits review on the breaking preview path only. It does not certify a compatible upgrade or authorize publication.

1. Add a numbered entry to `lang/DECISIONS.md` declaring the class, for example `(class D)`. Link the decision file from that entry. Reference the entry as `lang/DECISIONS.md §56` or `decision 56` in the assessment. A subsection such as `decision 56.3` refers to the whole numbered entry, including subheadings and code examples. Only a numbered top-level heading starts another entry. The gate follows numbered Markdown fragments and checks every entry in lists and inclusive ranges such as `decisions 55 and 61` or `lang/DECISIONS.md §§55–61`. Use a number for each explicit ledger reference. An unresolved section or range blocks review. A lone `§` can refer to the specification when the ledger is unnamed.
2. For each D or E assessment, set `decision` to a lowercase file stem in `scripts/stability/decisions/`. Use letters, digits and hyphens. The separate JSON file must name the same `class`, the exact `assessment` as `file.json#1` (rows start at 1) and the numbered `section`. Include `affected_consumers`, `deprecation`, `migration` with before and after code, `verification`, `rollback`, `approved_by` and `approved_at` with a time zone. Class E also requires `isolation`. Reviewers verify the authority, scope and substance of approval.
3. Correct an understatement by adding a higher D or E row. Keep the originals. Put the same set of prior row references in a `supersedes` array on both the correction and its decision. For example, the host defect decision covers only `m2-scheduler-defects.json#1`. Omit the array on both sides for a new change. The gate rejects duplicate or missing targets and forward references within a file. Reviewers must check that every named row concerns the approved change.

Keep the assessment and decision files and their directories in the repository as ordinary files and directories. The gate rejects symbolic links. It reads class declarations in all assessment prose and linked entries, including link labels and lists. A qualification about pinned builds does not cancel a declaration. Negations such as “not class D” do not raise the class. Prose checks cannot identify unmentioned breaks. Exercise the before and after cases independently.

The breaking `0.2.0-preview.3` line separates these decisions from the `0.1.0-preview.3` pin. See the [hidden record](../scripts/stability/decisions/hidden-records.json), [service key](../scripts/stability/decisions/service-keys.json) and [host defect](../scripts/stability/decisions/thrown-null.json) decisions and the [upgrade guide](migration.md#upgrade-to-020-preview3).

## Executable gates

Install the pinned development tools once with `npm ci --ignore-scripts`. The offline gate uses the same Markdown parser as the documentation site.

~~~sh
npm run test:compat
npm run test:all
node scripts/stability/check.mjs --base "$(git rev-parse origin/main)"
node lang/evaluation/trials/run.mjs controls
~~~

Use the actual target branch for the base check. It compares committed history up to HEAD. The ordinary gate works offline without Git history. It emits a JSON report with the candidate digest, changed entries, additions and a verdict for each baseline. A difference or missing contract fails the command. Additions are visible for review. Pull request CI also rejects edits to history or missing change records. Local release packaging runs the contract gate before building archives. Browser and package tests, independent application parity and maintainer review remain separate release requirements.

The gate checks the preview 2 main branch at `5750611dc2ed12ca9f59369f0f12f3f5ff4c7529` and the research pilot separately. The pilot adds the feedback command and its flags. Most entries overlap, so report each baseline separately.

The pilot baseline comes from commit `ce0e59fdd12217c04ad5ebb3ae8be426b6ce1a9e`. It covers the CLI inventory and flags, aliases, library signatures and type visibility, MCP input schemas, six diagnostic probes, generated exports and declaration digest, verification outcomes, host calls, tags and exact integers. Entry counts measure contracts, not application tests. The harness runs a fixed, trusted program in a disposable directory. It does not execute application code, contact providers or fetch old compilers. The declaration digest is intentionally conservative. Formatting-only changes may require review. No finite corpus proves full compatibility.

The additional snapshot at `bcf8df0de2e8af029149b6d3a68e39b5b92ca461` freezes the M1 and M2 behaviour before the version bump. Its flat programs cover hidden record construction and field reads, both mixed service supplies and a Console callback throwing null. The previous snapshots remain independent. Approved decisions never suppress contract differences.

To add a supported reference, first audit the source checkout. The capture command executes that checkout's code. Generate a new file outside the repository, repeat and compare the outputs, review the contracts, then add the snapshot under a new revision name in `scripts/stability/baselines/`. Retain previous files. Do not capture a failing candidate as a replacement for the expected result.

~~~sh
node scripts/stability/check.mjs --capture /trusted/checkout /private/new-baseline.json
~~~

## Release evidence

Retain the compiler and runtime identities, fixture revisions, comparison report, independent application results, unresolved exceptions, migration instructions and rollback test. Track broken programs, changed public interfaces, unexplained behavioural differences and migration effort. The compatible release target for unexplained regressions is zero. Record unknown migration effort as unknown. Report responsiveness separately as elapsed time from reproduction to a passing compatible fix. Keep raw application evidence private and obtain permission for each external report.
