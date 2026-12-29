# Cork Feedback Privacy Charter

You control whether Cork records a task and whether a separate contribution leaves the local study store. Ordinary development works with both choices off. This experimental exchange has no remote service.

## Separate choices

Collect only with the application's permission. Connection is manual by default. A separate terminal confirmation grants standing permission for statistics within one local project and cohort. Linkability is optional. A new destination requires a new connection. An expanded schema requires renewed consent. A task session follows its process environment, so do not pass it to unrelated tools.

## What the exchange accepts

The closed `cork.contribution/1` schema permits a random submission ID, optional random project ID, synthetic marker, package version, task complexity and one of two payloads.

- **Statistics** include tool counts, duration bands, selected feature exposures, check and build outcomes, allowlisted diagnostic codes and transitions, verification counts, uncovered warnings, classification gaps, finding categories and reported unmet outcomes.
- **Reviewed findings** contain one controlled topic, category, impact, confidence and quality. The operator must confirm each item.

No source, free text, diagnostics prose, paths, command arguments, real project names, local content hashes, event identifiers, exact event times, credentials or customer data belong in a contribution. Version and rare combinations can still be identifying. Treat even unlinked statistics as private. Never enter sensitive data into a local finding.

## Storage and deletion

Local sessions default to 30 days. Run `cork feedback prune` to remove expired sessions. Separate exports, local reports and backups require their own cleanup. An export can include linkable hashes or reviewed prose. Never use exports as automatic submission payloads.

Queued payloads expire after seven days or at session expiry, whichever comes first. The client discards accepted payloads and keeps local receipt and deduplication metadata through session expiry or 30 days past the item expiry, whichever is later. Connection settings persist in the private home. Use `disable all` to turn them off.

The receiver retains contributions for 30 days. Withdrawal removes the record and review histories that referenced it. Only a random ID and expiry remain for 30 days to reject late replays. Rejected payloads are discarded. The last 100 incident IDs and reasons expire after seven days. Cleanup runs on store access, including `cork feedback inbox prune DIR`. Dormant disks require operator cleanup. Removing the client alone cannot withdraw a received contribution.

## Before any external pilot

No network service, remote account or hosting permission is implied by a local connection. A remote pilot would require separate operator enrolment, authenticated transport, access controls, retention and deletion tests, an incident contact and approval of the deployment. Never paste private evidence into an issue, pull request or Actions log.

[Review the contribution commands](contribute.md) or [see how changes are approved](governance.md).
