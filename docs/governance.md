# Research governance

The local rehearsal separates an observation, an investigation and an approved change. A repeated complaint can justify an experiment. A language change also needs a reproduction, alternatives, a compatibility decision and a measurable outcome.

## Private intake

Use a dedicated local directory owned by the operator. Run [the pilot](contribute.md#run-a-local-pilot) first. Use the following commands with the same directory.

~~~sh
cork feedback inbox report "$study/inbox"
cork feedback inbox report "$study/inbox" --json
cork feedback inbox board "$study/inbox"
cork feedback inbox history "$study/inbox"
cork feedback inbox prune "$study/inbox"
~~~

The report separates synthetic and field cohorts, then groups by package version and task complexity. It lists draft identifiers, severity queues and receipt-linked evidence. The board projects only generic labels, state and a checklist. All views are private. The simulation makes no GitHub requests.

For an explicitly approved local handoff the maintainer can ingest one restricted JSON packet with `cork feedback inbox ingest DIR FILE`. Restrict this to known operators. It is an administrative import, with no identity check on the supplied file. Never ingest raw events or v1/v2 bundles here. Packet size is capped at 16 KiB. Replaying the same ID and body returns the original receipt. A conflict or invalid packet produces a rejected result and a reason. Check the returned state even when the command completes.

Keep the local store on one host. It uses an exclusive directory lock and atomic replacement. If a process stops mid-write, pause jobs, verify no writer is running and inspect the private directory before clearing a stale lock. Do not copy data into an issue. This file store is for small local studies.

## Owner decisions

Run `cork feedback policy --json` for the decision schema, permitted transitions and required checks. The local owner label is set at initialisation. It models one independent reviewer. A typed approval is a local attestation. It cannot prove a GitHub identity or substitute for required reviews.

1. Choose a draft from the JSON report. Save a private decision file with its `draft`, `reviewer`, distinct `author`, `state` set to `investigating`, compatibility `change` and a permitted `reason`.
2. Run `cork feedback inbox decide DIR FILE`. Inspect the proposed entry before confirming. For each further decision include the prior decision ID as `previous`. Changed supporting submissions produce a new draft ID and require fresh review.
3. For `proposed`, include a full `proposal` with the exact evidence IDs and matching `assessment`. Use the [Stability Charter](stability.md) to classify impact. D and E stop the compatible release path.
4. Approval precedes implementation. Pin the full implementation commit at `implemented`. For `verified`, `release-approved`, `released` and `measured`, retain that commit and attest to compatibility, regression, privacy and rollback checks. At measurement include a metric and the before and after counts. Reopen an investigation if the remedy failed.

The local status names are simulations. They cannot publish issues, change a branch, grant permissions or release software. Run `cork feedback demo` to exercise this path with invented projects and a simulated commit. The older file-based study backlog remains a separate local research record.

## Proposed GitHub controls

Use a private project for reviewed administrative work. Give the research identity read access by default. Require independent human approval for proposal acceptance, release, policy expansion, admin appointments and every public disclosure. Initially one owner makes these decisions. A future language admin team can receive specific delegated rights. Keep bot authorship separate from the human reviewer. Labels support triage and never confer permission.

Before activation, check organisation plan support, protected branches, required checks, independent review, restricted environments and bypass permissions. Verify a negative test with an unapproved change. Use only a newly written synthetic reproduction for any public issue. Private evidence, contributor IDs and private decisions stay outside GitHub.

## Review cadence

Review potential correctness and compatibility risks promptly. Review common friction and positive patterns weekly, then assess larger proposals monthly. Compare releases on matched inputs with independent behavioural tests. See [language health and roadmap](health.md) and [research methods](../lang/feedback/README.md).

## Rehearse GitHub review

The read-only research workflow runs the local synthetic tests on pull requests. The proposed branch rules remain a separate administrative action. Try `cork feedback inbox github DIR FILE` with a synthetic JSON fixture containing a GitHub-style `pull_request`, `reviews` and `check_runs`. See [the dry-run tests](../lang/feedback/governance.test.mjs) for the exact fields.

The model expects an open, non-draft change targeting main, an independent owner approval on the current head and the latest successful compatibility, regressions, privacy and rollback checks on that head. Stale reviews fail. An eligible simulation never authorises a merge. A live integration would need to fetch authenticated facts, verify check sources and enforce the matching rules on GitHub itself.

## Test authenticated intake locally

In a trusted source checkout on Node 24, run `npm run test:research`. This creates disposable credentials and a synthetic inbox, exercises the HTTP service on a random loopback port and closes it. It also checks the proposed GitHub configuration files offline. The compiler, editor and `cork feedback sync` never start the service or send HTTP requests.

The standalone rehearsal accepts synthetic contributions only. Each seven-day grant controls its own receipt lookup and withdrawal. After expiry or revocation an operator needs the inbox administrator to delete retained records. Inbox retention remains 30 days with cleanup on access. Keep the token file private. Use the [local intake runbook](../scripts/research/README.md) for manual testing. There is no hosted intake endpoint.
