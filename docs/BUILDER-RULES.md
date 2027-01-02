# Contributor process for planned work

This process applies to contributors and automated agents working through Cork's planned waves and work packets. Occasional contributors are welcome to open an issue first; small bug reports and documentation fixes do not need to follow the whole process. See [CONTRIBUTING.md](../CONTRIBUTING.md) and [governance](governance.md).

## 1. Invariant

Builders are never idle, and their work closes waves and work packets (WPs) on the plan. Every branch or PR names the WP or wave it serves. Repair, cleanup or infrastructure work counts only when it names the WP it unblocks.

## 2. Measure

Progress is measured only by waves and WPs. A WP counts to the degree that the behaviour assertions and specs it defines pass, and it is done when all of them pass on the integration branch. Issues, PRs and merges are never counted, because splitting work inflates them. A WP with no defined assertions is "unmeasurable" until assertions are written. There are no throughput or pace targets.

## 3. Builder rules

- Keep 2–3 packets going in separate worktrees, and never wait on CI or review.
- Write "Done when" and the acceptance assertions before coding.
- Keep PRs to about 400 changed lines or fewer.
- Allow at most 2 BLOCKING fix rounds, then split or escalate.
- Seat reviews start on push, in parallel with CI. Findings are marked BLOCKING or MINOR, and only BLOCKING findings fail a review or count as a round.

## 4. Supervisor kernel

Every supervisor run opens with five questions:

1. What is the next plan item, and who owns it?
2. What has each builder produced since the last run?
3. What blocks each PR?
4. Is plan work coming first?
5. Is there anything only the owner can decide?

Every run ends with a real, checkable action, or "NO ACTION:" with evidence. A builder being busy is not an action.

An outside check verifies this and raises an alarm on any breach of these invariants:

| ID | Breach |
| --- | --- |
| I0 | Unlinked work: work that does not name the WP or wave it serves, or the WP it unblocks. |
| I1 | A builder is idle for more than 10 minutes while plan work is available. |
| I2 | A PR is over the size cap or the fix-round cap. |
| I3 | A builder is waiting on CI or review with no second packet. |
| I4 | A supervisor reports an action that cannot be verified. |
| I5 | A builder is stuck on a permission prompt. |

## 5. Reviews

The builder model never holds a review seat. Reviews use two independent review seats from different model families than the builder. Every seat reviews the full PR diff.
