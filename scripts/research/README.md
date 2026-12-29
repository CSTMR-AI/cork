# Private intake rehearsal

Run from the checkout on a trusted POSIX machine with Node 24. Use only disposable synthetic inputs. The following commands allocate no external resources.

~~~sh
npm run test:research
study="$(mktemp -d)"
mkdir -m 700 "$study/inbox"
node lang/cork feedback inbox init "$study/inbox" owner
node scripts/research/intake.mjs issue "$study/inbox" "$study/token"
node scripts/research/intake.mjs serve "$study/inbox"
~~~

The issuer prints a grant ID and expiry. The server prints a random loopback URL. Stop with Ctrl+C. The test suite is a runnable client example. Send only a synthetic cork.contribution/1 JSON object (16 KiB maximum) with a Bearer token read from the owner-only file. Never paste the token into logs or command arguments. POST to the printed URL for a receipt (201, retry 200). Append /ID using the contribution ID for GET or DELETE. An invalid grant returns 401. Wrong scope on lookup returns 404. Invalid schema returns 422. Retry temporary 503 errors with the same ID. Revoke with `node scripts/research/intake.mjs revoke "$study/inbox" GRANT_ID`. Revocation leaves existing records subject to retention. Destroy the disposable study directory after stopping. Never expose this cleartext listener on a network.

## Decision inventory

Everything below is proposed. No apply script exists.

* In the existing public repository, review existing protections first. Substitute the verified owner's write-enabled login in github/CODEOWNERS.template for a separately reviewed .github/CODEOWNERS change. Verify owner recognition on main before enabling the single main.ruleset.json ruleset. Confirm Actions app ID 15368 and both job names on an actual PR before requiring them. The build job covers compatibility and regressions, synthetic covers local privacy tests. Keep rollback evidence as an explicit manual review requirement. No force pushes, deletion or bypass. The owner cannot author or last-push a PR they must approve. Use an independent author or defer it.
* administration.json describes one private organisation Project for sanitised administrative cards only, one owner, three fields, read-only default Actions permissions and four main-only environments with independent owner review. No new repository, bot, webhook or paid runner. Review explicit workflow permissions separately. Environments protect only jobs referencing them. No current release or Pages job is gated by these templates. Do not enable publication. Test denial for stale, self-approved and failing changes before relying on controls. Save previous settings privately for rollback. If unavailable on the current plan, stop.
* Recommended first pilot after separate approval uses one existing private host, one unprivileged service account, one encrypted private data directory, one internal DNS record, one TLS certificate at an existing internal reverse proxy, one private HTTPS route and one revocable grant per approved operator. No public ingress, external database or telemetry. Keep receiver loopback-only. Before any real data, separately review the synthetic restriction, consent and transport, certificate renewal, rate limits, disabled request logging, grant rotation, operator deletion after expiry and scheduled daily pruning. The small single-writer store caps records including tombstones at 1,000. It is unsuitable for high availability. Stop the receiver, remove the route, revoke grants and clean retained data to end a pilot.
* Expected incremental cost is $0/month only with existing plan entitlements, included Actions capacity, spare host storage and managed internal TLS. Labour is excluded. No paid fallback authorised. Obtain a quote and approval if any prerequisite is missing. Restore prior settings only under an approved rollback.
