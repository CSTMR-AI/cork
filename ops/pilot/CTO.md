# Cork synthetic pilot operator sheet

Use a private working copy of the supplied branch. No part of this procedure authorises a merge, production change, purchase, public issue, package publication or application evidence. Stop if a prerequisite would cost money. Budget for every item is $0 incremental. Do not copy the pilot directory into the public repo's active configuration.

## 1. GitHub

Use the existing authorised organisation administrator account with GitHub CLI, Python 3.10+ and access to all private organisation Projects. Required capabilities are organisation Projects read/write, repository administration, environments write, checks, contents, pull requests and member permission reads. No new identity or plan. Confirm the existing public repository includes these features, current billing has headroom, and organisation Project defaults are private with no base access. Check for an existing Project of the same name across the organisation first. Do not run simultaneous provisions. Retain the previous settings privately. Review existing default workflow permissions (read, no PR approval), explicit workflow grants and competing branch protections. Do not change unrelated controls.

From the checkout root run each command separately. Stop on any failure. A failed operation may have created a partial resource. Inspect that resource in GitHub before rerunning. The scripts intentionally refuse to replace conflicting settings.

~~~sh
python3 -B ops/pilot/github_test.py
export CORK_NO_COST=confirmed
python3 -B ops/pilot/github.py project
python3 -B ops/pilot/github.py environments
~~~

1. In CSTMR-AI → Projects → Cork Language Evolution → Settings → Manage access, verify private visibility, base role No access, only Daniel (@dgroch, user 2666385) as explicit admin and no additional grants. Review inherited organisation-owner rights. Leave repository links, integrations and automatic imports off. Use Status, Compatibility class and Severity for synthetic administrative cards only. Never enter evidence, grant IDs or receipts.
2. In CSTMR-AI/cork → Settings → Environments verify release, public-disclosure, collection-policy and administrators. Each must require only @dgroch, prevent self-review, disallow administrator bypass and allow exactly branch main with no tags. If the API ignores the bypass field, uncheck “Allow administrators to bypass configured protection rules” in that environment, save and rerun environments. Do not add secrets. Environment names and branch policy are visible on this public repository. Protection applies only to jobs that reference an environment. This does not retrofit deployment workflows or authorise a release.
3. **Separate main approval required.** The ruleset must wait for an independently authored, reviewed change putting ops/pilot/CODEOWNERS.proposed at .github/CODEOWNERS and .github/workflows/research.yml plus its tested dependencies on main. Check existing ownership policies before proposing this. Verify Daniel is recognised on GitHub. Obtain Daniel's separate authorisation before publishing or merging any prerequisite. Use a same-repo PR to main showing successful build-and-test and synthetic jobs from GitHub Actions (app 15368). Do not use a skipped job or invent a check. Set PR to that decimal PR number.

~~~sh
python3 -B ops/pilot/github.py ruleset "$PR"
python3 -B ops/pilot/github.py verify "$PR"
~~~

Verify Cork independent review is active on main, no bypass, code owner approval, latest push approval, stale dismissal, conversations resolved, up-to-date checks, no deletion or force push. Inspect an unapproved PR in the UI for blocked merge, stale approval after a push and failing check denial. Do not merge. Daniel cannot review his own authorship or latest push. Independently confirm rollback evidence before accepting changes. Do not proceed to team enrolment if a control is missing.

## 2. hermes-vps

Use existing authorised host administration only. Confirm spare nonproduction capacity and no extra billing for CPU, storage, networking, DNS or TLS. This assumes a Linux systemd host named hermes-vps, /usr/bin/node 24, /usr/sbin/nginx with SSL and limit_req modules, www-data, openssl, Python 3, runuser and an encrypted private /var/lib. Confirm the dedicated account name, directories, unit names and ports are unused on first install. Stage only the supplied deployment files on the trusted host in a root-owned private directory. Use the existing approved private transfer process and verify the SHA-256 out of band. Do not install dependencies, create public DNS, open firewall ports or modify a production proxy.

Set IP to the existing private IPv4 interface, DNS to the matching internal hostname, VPN to the narrow approved team VPN IPv4 CIDR, CERT and KEY to existing absolute full-chain and private-key **paths**. Confirm DNS resolves only privately, including IPv6, the existing firewall denies non-VPN access, no port forwarding exists, and the certificate is trusted on all clients. Use a separate nginx process with the existing binary and TLS material on port 8443. If this layout is unavailable, stop. Do not use a public fallback.

From the unpacked root on hermes-vps, as root, run

~~~sh
CORK_NO_COST=confirmed CORK_NONPROD_PRIVATE=confirmed bash ops/pilot/install.sh "$IP" "$DNS" "$VPN" "$CERT" "$KEY"
systemctl is-active cork-pilot.service cork-pilot-tls.service
ss -ltn 'sport = :18473 or sport = :8443'
curl --noproxy '*' -sS -o /dev/null -w '%{http_code}\n' "https://$DNS:8443/v1/contributions/00000000-0000-4000-8000-000000000001"
~~~

Expect 127.0.0.1:18473 only and the designated private IP:8443 only. Run curl from an approved VPN client and expect 401. From outside the approved network verify no connection or explicit denial using the same unauthenticated request. Verify certificate validation, no request logging, no shared caches and no public proxy. Never use insecure TLS. Reload only cork-pilot-tls after certificate renewal. No other nginx listener is reloaded. Service setup is repeatable with unchanged files during the grant period. After expiry or revocation stop and review any new study.

## 3. Staged team exercise

Only after GitHub and host controls pass, allocate slots 1, 2 and 3 privately to the three authorised operators, one each. In the existing secure file channel give each only team.mjs and its respective /var/lib/cork-pilot/slot-N file, copied as an owner-only file outside repositories. Never display or paste contents. Grants last seven days. Give operators the verified private origin and slot separately. Run slot 1 first. After its success add 2 and 3. Each operator uses Node 24 in a disposable directory with no application files. The client generates only fixed artificial data, including invalid synthetic controls. Do not run feedback sync, upload a bundle or enable an application session.

~~~sh
node team.mjs "https://$DNS:8443" "$SLOT" "$TOKEN_FILE" submit
~~~

Each expects a pass for authentication, rejection of a mock packet with the flag cleared, rejection of a modified fixture, valid submission, duplicate and receipt lookup. On the host run

~~~sh
runuser -u cork-pilot -- /usr/bin/node /opt/cork-pilot/ops/pilot/service.mjs accepted /var/lib/cork-pilot
~~~

After three accepted fixtures, each operator runs

~~~sh
node team.mjs "https://$DNS:8443" "$SLOT" "$TOKEN_FILE" withdraw
~~~

Confirm withdrawals on the host. This also revokes all pilot grants. Do not rerun submit after withdrawal.

~~~sh
runuser -u cork-pilot -- /usr/bin/node /opt/cork-pilot/ops/pilot/service.mjs withdrawn /var/lib/cork-pilot
systemctl disable --now cork-pilot-tls.service cork-pilot.service
~~~

On failure isolate the pilot immediately using the same disable command. Remove only the dedicated temporary study files and grant copies through approved private cleanup after review, including the stopped service's state and transfer copies. Retain only aggregate pass/fail results. The service prunes expired records daily when running. Stopped storage requires manual cleanup. For GitHub rollback use the private pre-change inventory and separate owner-approved reversal of only the pilot changes. Never disable unrelated protections.
