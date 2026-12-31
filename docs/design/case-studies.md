# Cork case studies: further candidates

*Draft, 1 January 2027. Companion to `THESIS.md`. Research only; nothing was rewritten.*

The first case study is **Medusa's payment refund flow** (MIT, pinned at [`15f04e74`](https://github.com/medusajs/medusa/tree/15f04e74b17149bd7dd6eaaa5918def52d85d74b)), chosen in `/workspace/cork-case-study/selection.md`. The fallback there is Ghost's gift subscriptions. This list adds candidates beyond Medusa, so the proof programme can cover money, permissions, state and entanglement across TypeScript, Python, Go and Ruby.

**Selection criteria:** permissive licence; a real, fixed, public bug report or pull request about money, permissions, state or entanglement; a slice of roughly 2,000 lines or less.

**Verification:** on 1 January 2027 I checked each repository, its licence (GitHub licence API) and every cited issue or pull request through the read-only GitHub API. Slice sizes are line counts of the listed files at the pinned commit. Where a file is much larger than the relevant code, the slice uses an excerpt, and that is noted.

| # | App | Language | Licence | Pinned commit | Public bug and fix | Theme | Slice |
|---|---|---|---|---|---|---|---|
| 1 | [Ghost](https://github.com/TryGhost/Ghost) | TypeScript | MIT | [`91417d99`](https://github.com/TryGhost/Ghost/tree/91417d99600678185d2fab14d9fcfe91756871c7) | [PR #33573](https://github.com/TryGhost/Ghost/pull/33573): members kept paid access after their gift subscription ended. [PR #33449](https://github.com/TryGhost/Ghost/pull/33449): partial Stripe refunds marked whole gifts as refunded. | State shared between jobs; money | ~1,180 lines, or ~2,700 with all of `gift-service.ts` |
| 2 | [Payload CMS](https://github.com/payloadcms/payload) | TypeScript | MIT | [`e2ef4037`](https://github.com/payloadcms/payload/tree/e2ef403795f40adaa150f53263b49c0adc86c5cf) | [PR #19678](https://github.com/payloadcms/payload/pull/19678): polymorphic joins did not apply each collection's read restrictions independently. | Permissions | 1,486 lines |
| 3 | [Saleor](https://github.com/saleor/saleor) | Python | BSD-3-Clause | [`2621df26`](https://github.com/saleor/saleor/tree/2621df2675c9fbd158ad7cf242f89952b62c13f2) (the fix) | [Issue #19612](https://github.com/saleor/saleor/issues/19612), fixed by [PR #19667](https://github.com/saleor/saleor/pull/19667) and forward-ported in [PR #19676](https://github.com/saleor/saleor/pull/19676): a gift card restricted to one customer was enforced in the promo-code flow but not in the transaction flow. The issue states it is a product bug, not a security issue. | Permissions; one rule in two places | 1,069 lines |
| 4 | [Saleor](https://github.com/saleor/saleor) (second slice) | Python | BSD-3-Clause | [`80205e99`](https://github.com/saleor/saleor/tree/80205e99997fe45bc0301ddeecbab40ff184b001) (the fix) | [PR #19766](https://github.com/saleor/saleor/pull/19766): an order stayed marked "Overcharged" after its prices were recalculated, because the stored charge status was not refreshed. | Derived state that drifts | 1,178 lines (`saleor/order/calculations.py`) |
| 5 | [Gitea](https://github.com/go-gitea/gitea) | Go | MIT | [`a43bac63`](https://github.com/go-gitea/gitea/tree/a43bac6307b7bc01b44d2072825cc53252165f7d) (the fix) | [PR #40791](https://github.com/go-gitea/gitea/pull/40791): permission and visibility checks were missing on several API endpoints (labels and milestones, user keys, repository teams, team review requests). Related: [PR #40274](https://github.com/go-gitea/gitea/pull/40274), package links made without repository access. | Permissions repeated per entry point | ~1,550 lines for the review-request path |
| 6 | [Headscale](https://github.com/juanfont/headscale) | Go | BSD-3-Clause | [`f2df4429`](https://github.com/juanfont/headscale/tree/f2df44295aba2c83a0f4ac10a82077155bf23a7b) (the fix) | [Issue #3709](https://github.com/juanfont/headscale/issues/3709): `policy set` with an empty file reported success and stored an empty policy; after a restart the server allowed all traffic. Fixed by commit [`f2df4429`](https://github.com/juanfont/headscale/commit/f2df44295aba2c83a0f4ac10a82077155bf23a7b), with no linked pull request. | Permissions; stored state diverging from live state | ~600 lines, using the policy functions in `hscontrol/state/state.go` (the file is 4,098 lines) |
| 7 | [Solidus](https://github.com/solidusio/solidus) | Ruby | BSD-3-Clause | [`c01bf0a3`](https://github.com/solidusio/solidus/tree/c01bf0a3b4aea3d4c8ceb870a836a5bbe28f2ad0) (the fix) | [Issue #6708](https://github.com/solidusio/solidus/issues/6708), fixed by [PR #6737](https://github.com/solidusio/solidus/pull/6737): refunds could exceed a payment's amount after a partial capture, for example 6.00 refunded against a payment captured at 2.00. | Money; an invariant checked in one place but not another | 622 lines |
| 8 | [Spree](https://github.com/spree/spree) | Ruby | BSD-3-Clause | [`bb605d25`](https://github.com/spree/spree/tree/bb605d2547dc0231efb3113568185e0be9972d36) (the fix) | [Issue #15761](https://github.com/spree/spree/issues/15761), fixed by [PR #15769](https://github.com/spree/spree/pull/15769): Stripe refunds that were still pending were recorded as completed. | State; requested versus succeeded outcomes | ~1,300 lines |

## Notes on each candidate

1. **Ghost gifts.** Already the fallback in the selection document. Best for entanglement: gift behaviour was earlier consolidated from Members, Payments, Stripe and other callers ([PR #29722](https://github.com/TryGhost/Ghost/pull/29722)). The gifts folder is about 5,040 lines, so the slice needs cutting. The PRs refer to internal Linear tickets rather than public issues.
2. **Payload joins.** A permission rule that must hold separately for each target. Useful for showing protected decisions outside money. No money involved.
3. **Saleor gift cards.** The same restriction enforced on one path and missed on another, which maps to "one command shared by every entry point" in the council synthesis.
4. **Saleor charge status.** A stored status derived from other values and left stale. This is a good test of whether Cork helps at all; a compiler rule about ownership does not by itself recompute derived values, so this candidate may show where Cork adds little.
5. **Gitea permissions.** Several entry points each applying their own checks. Go has no generics-based branded types in the same style as TypeScript, so the baseline comparison would differ by language. Gitea is a large codebase; keep the slice to the review-request and teams paths.
6. **Headscale policy.** A permission decision that failed open later, not when it was made. Useful for protected values that represent a validated policy. Only a commit is cited, so the page should link the issue and the commit.
7. **Solidus refunds.** Small and clear, with numbers in the issue. The invariant spans refund creation and later capture, so it also tests declared transactions.
8. **Spree refunds.** Distinguishes a requested refund from a succeeded one, which maps directly to distinct types for requested, approved, succeeded and failed refunds.

## Suggested order

1. Medusa refunds (already chosen).
2. Solidus refunds, as a Ruby money case with a small slice.
3. Saleor gift cards, as a Python permission case with one rule on two paths.
4. Ghost gifts, for entanglement.
5. Spree refunds, Gitea permissions, Payload joins and Headscale policy, as time allows.

Saleor's stale charge status is worth including precisely because it may show a limit of the approach.

## Excluded

From the earlier selection research: NocoDB, Directus, Vendure, Lago, Formbricks and Immich (non-permissive or copyleft licences). Also checked for this list: PocketBase (MIT, but the repository is archived), Maybe (AGPL, archived), Firefly III (AGPL), Vikunja (AGPL) and ZITADEL (AGPL). django-oscar (BSD-3-Clause, Python) was checked; its recent fixed bugs found were smaller (a voucher check crashing for signed-out users, [PR #4673](https://github.com/django-oscar/django-oscar/pull/4673); a stock-allocation deadlock, [PR #4594](https://github.com/django-oscar/django-oscar/pull/4594)), so it is a reserve rather than a shortlist entry.

## Framing

All cited bugs are fixed. Credit each project, link pinned permalinks, and keep licence notices with any copied code. Present each project as having found and fixed the bug itself; the question is whether the compiler would have prevented it, not whether the maintainers were careless.
