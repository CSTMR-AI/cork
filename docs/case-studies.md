# Design case studies

How much of a design survives a change by someone who knows only one module? Start with a working application, introduce one mistake at a time and record the first check that catches it. The [design thesis](design.md) predicts an advantage when a change crosses a declared boundary. A change inside the owner is a useful control.

## A comparison you can run today

The [to-do experiments](examples.md#what-the-three-edits-show) use temporary copies of the Cork and strict TypeScript implementations in `examples/m3-todo`. Both versions support adding, completing, removing, looking up and listing tasks. They share a JSON store adapter. Follow the gallery instructions to repeat these edits.

| Change | Result in this checkout | What explains the result |
| --- | --- | --- |
| Make the store import the app | Cork rejects the cycle. TypeScript accepts the edit and its behaviour tests pass. | The new import closes a dependency loop without reading an uninitialised binding. |
| Import the internal title helper from the app | Cork rejects the private import. TypeScript accepts it and its tests pass. | The parent’s Cork export list hides the helper module. Merely importing the helper leaves the tested outputs unchanged. |
| Overwrite the title when completing a task | Cork reports [TABLE_OWNERSHIP](diagnostics.md#table_ownership). TypeScript accepts the call. Its behaviour test fails. | The TypeScript app receives the full adapter. The table name, key and replacement string fit the write signature. |

The choice of interface matters. Construct the store outside the TypeScript app and give the app only its public methods. A direct call to a missing write method would then be a type error. An import rule could restrict access to internal files. The experiment runs no such linter. The TypeScript baseline already has a branded task ID, while this Cork example uses an ordinary `Int`.

For a control, consider pointing the completion view at the removal table. Both tables hold booleans. [Changing the view](modules.md#review-a-change-against-git) can pass the Cork checker and appear in the architecture diff. A test that completes a task and reads it back can tell the reviewer why that change matters. Also compare [incomplete rows](guarantees.md#running-the-m3-example) before assuming identical behaviour on malformed data.

## Proposed studies

These are candidate experiments adapted from the [original case study notes](https://github.com/CSTMR-AI/cork/blob/d26aee6ad38a8c248e1621ffedb7eb70ceac24c9/docs/design/case-studies.md). The questions describe faults to introduce in isolated fixtures. They make no claim about the current behaviour of any upstream project. This page reports no Cork port or benchmark for them.

| Candidate | Change to try | Evidence to collect |
| --- | --- | --- |
| Medusa refund recovery | Approve two different amounts and recover the first request after the second. | Compare the first approval, the provider’s call and the recorded amount. Can a later lookup substitute the second amount? |
| Solidus partial capture | Request one cent more than the captured amount, while staying below the original authorisation. | Exercise both the exact limit and the next cent through every entry point. Check that a rejected request leaves no write. |
| Spree refund status | Return a pending result, then deliver success twice. | Count completed records after each step. Distinguish the request, provider response and stored outcome. |
| Saleor gift restrictions | Apply the same customer restriction through two different paths. | Try the wrong customer on each path. Check whether both paths consult the same decision. |
| Ghost gift expiry | Run the expiry job and a renewal in opposite orders. | Compare the final access decision and stored state across both schedules. |
| Saleor derived charge status | Change a price without refreshing the stored status. | Recompute the expected status independently. A single authorised writer can still leave stale data. |

## How to compare one change

1. **Pin the evidence.** Choose a public reproduction, identify the upstream fix and record the exact revisions before and after it. Check the licence and preserve notices. Confirm the failure on the earlier revision and the recovery on the later one. Keep the affected paths small enough to inspect, including the caller and adapter.
2. **Agree on behaviour first.** Write independent expectations for values, failure classes, stored rows and significant calls. Include a success, a refusal, a repeated request and an interruption. Preserve the same external inputs and provider responses in both versions.
3. **Use a strong baseline.** Keep the upstream repair as a reference. For a TypeScript comparison use strict checking, restricted constructors, branded types, narrow interfaces, import rules and runtime validation where appropriate. Record which controls actually ran. Include the extra build step, adapter code and maintenance cost of a Cork version.
4. **Separate the results.** For each edit report compiler rejection, lint finding, diff for review, test failure or no detection. Record a wrong rule inside an authorised operation too. If the experiment needs a [proposed feature](design.md#proposals-to-evaluate), leave the result open until it can be run.
5. **Measure the editing task.** Give each participant the same starting problem and acceptance tests. Count correct completions, information read, retries, boundary violations and work moved into host code. Keep simulated tasks separate from [authorised field studies](feedback.md). Report missing evidence and cases where the baseline suffices.

A small comparison can show why one change failed. It takes repeated changes across different tasks to judge whether a design makes maintenance easier.
