# M4 cumulative regression table

Run both commands from the repository root with Node 24 after installing development dependencies.

```sh
node --test --test-isolation=none lang/compiler/{capabilities,error-payloads,deep-structures,proof-memo}.test.mjs
node scripts/check-m4-acceptance.mjs
```

The first command runs the capability, payload, deep structure and proof memoization cases together, including the controls.
The second compares acceptance and rejection against develop at `3655ede`.
Denied means `CAPABILITY_EXCEEDED` on the bounded export naming the service and grant.
Missing means `MISSING_EFFECT` on the undeclared dependency. Granting Database leaves an
omitted declaration missing. Replacing the read with a pure implementation must succeed.

| Review | Reproduction or control | Expected | Before (4996011) | After |
| --- | --- | --- | --- | --- |
| 1 | Cash across currencies via error JSON, forged Rate via host error | Reject opaque payloads (§64) | Pass | Pass |
| 1 | Re-export private nested service, grant alone, private record | Reject private signature | Pass | Pass |
| 1 | Provider method, declared provider dependency, private helper | Denied | Pass | Pass |
| 1–2 | Forwarded main returning opaque Money or Rate, including two hops | Runnable check requires Show, Int runs | Pass | Pass |
| 1 | Arrow constant interop report and absent wrapper | Pre-existing reporting discrepancy, follow-up outside effect checking | — | — |
| 2 | Unsatisfied concrete given Json | Pre-existing limit, outside this change | — | — |
| 2 | Derived container Json bypasses owner decoder | Pre-existing limit, outside this change | — | — |
| 2 | Provider state initializer through helper, including unused service | Denied | Pass | Pass |
| 2 | Json(Errors(Int)) | Accept without crashing | Pass | Pass |
| 3 | Free variable in transparent record error payload | Accept and preserve JSON | Pass | Pass |
| 3 | Direct and indirect Lookup, provider, aliases and unused operations | Denied only on the selected path | Pass | Pass |
| 3–4 | 2,200-link chain and cycle, depth-15 shared graph, opaque exits | Terminate, linear evidence, reject opaque exits | Pass | Pass |
| 4 | Generic Maybe wrapper directly and via provider | Denied | Pass | Pass |
| 4 | Prelude min and sort with custom Ord | Denied | Pass | Pass |
| 5 | Higher-kinded Route(f(a)) | Accept without crashing | Pass | Pass |
| 5 | Applied Result(Int, Text), read on Int | Denied | Pass | Pass |
| 5 | Applied Result(Int, Text), read on Text | Missing | Pass | Pass |
| 5 | Nested Route with method constraint | Denied | Pass | Pass |
| 5 | Derived Generate(Box) with Key field | Denied | Pass | Pass |
| 6 | Concrete given Lookup(Int) on pay with and without caller go | Denied | Both missing | Pass |
| 6 | Three Box wrappers ending at pure right, and inlined control | Missing | Denied, inlined passes | Pass |
| 6 | Even depth or read on selected right | Denied | Pass | Pass |
| 6 | Separate Route and Lookup with three wrappers | Missing for left, denied for right | Both denied | Pass |
| 6 | Recursive Nest(Key) with Leaf(Int) | Missing | Denied | Pass |
| 6 | Recursive Nest(Key) with Leaf(Key) | Denied | Pass | Pass |
| Extra | Recursive Wrapper argument with and without field use | Denied only for field use | Phantom denied | Pass |
| Extra | Unresolved and unused export givens | No new obligations | Pass | Pass |
| Extra | Overlapping Generate(a) and Generate(List(a)) | Accept and terminate | Pass | Pass |
| Extra | Custom generator introduced by a recursive step | Denied only if the field uses it | Phantom denied | Pass |
| 1–6 | Develop acceptance suite | 360 fixtures, 6 controls and 135 bounded variants | Pass | Pass |

The initial run passed 69 of 74 tests. With the four extra controls above,
the same suite passed 71 of 78 on an archive of `4996011` and 78 of 78 after
the fix. All seven failures were diagnostic mismatches on rejected programs.
Both runs matched all develop acceptance counts. Rows marked with a dash
document existing limitations and are outside the pass count.

## Round 8 crash checks

Run the stress cases separately with `node --test --test-isolation=none lang/compiler/deep-structures.test.mjs`.
All 11 failed on an archive of `78b7d1f`. The original 78 and the 11 new cases
pass together (89 of 89) with the default Node.js stack.

| Review | Reproduction or control | Expected | Before (78b7d1f) | After |
| --- | --- | --- | --- | --- |
| 7 | Unused and used Generate and Eq givens over 2,200 records | Accept all four | Stack overflow | Pass |
| 7 | Custom generator at the last record | Denied when selected, missing when granted or unused, pure control accepted | Stack overflow | Pass |
| 7 | Formatted runnable main, foreign result and error payload over 2,200 records | Reach Int in Generate, Show and Json proofs | Stack overflow | Pass |
| 7 | CLI check of 4,000 records from stdin | Return the complete derived proof in JSON | COMMAND_ERROR | Pass |
| 7 | Repeated fields over 12 levels | Share 13 distinct proof nodes | 8,191 nodes | Pass |
| 7 | Unused slot alongside a demanded constraint with 2,200 List applications | Resolve only the used slot | Stack overflow | Pass |
| 7 | Recursive dictionary comparison with 5,000 shared type wrappers | Terminate and retain Database | Stack overflow | Pass |
| 7 | Inherited Eq through 5,000 interfaces | Accept and use the parent operation | Stack overflow | Pass |

## Round 9 proof memoization

Four of the eight new tests passed on an archive of `9f6359e` and
eight of eight after the fix. The original 89 and the new cases pass
together (97 of 97). Both pair orders use `same(x) = x == x` with
`given Eq(Nest(List(List(a))))` and `More(Nest(List(a)))`.

| Reproduction or control | Expected | Before (9f6359e) | After |
| --- | --- | --- | --- |
| `Pair(Nest(List(a)), Nest(a))` | Reject with `no evidence for Eq(a)` | Accepted | Pass |
| `Pair(Nest(a), Nest(List(a)))` | Reject with `no evidence for Eq(a)` | Pass | Pass |
| First pair with `Int` in place of `a` | Accept and retain the growing proof with evidence for `Int` | Reused ordinary proof | Pass |
| First goal and recursive field wrapped in `Maybe` | Reject with `no evidence for Eq(a)` | Accepted | Pass |
| Separate `Box(List(Int))` nodes and a changed inner argument | Share equal proofs and check the changed argument | Pass | Pass |
| `Eq` and `Ord` prerequisites for `List(Int)` | Reject missing `Ord` | Pass | Pass |
| `Pair(Tree, List(Tree))` with a recursive list field | Close each cycle at its own root | Pass | Pass |
| Cached `Wrap` containing an active `Nest` through explicit `Eq(Box(a))` | Reject cyclic evidence | Accepted | Pass |
| Develop rejection comparison | Reject all 512 inputs | One newly accepted pair | Pass |

The differential check includes all 14 conformance inputs and 496 test
literals rejected by the pinned develop checker, plus both pair orders.
It checks rejection independently of diagnostic wording and fails on a
crash. The accepted corpus, six controls and 135 bounded variants still run.

Deep law checking and roundtrip comparison can overflow the stack, and
branching recursive evidence can grow exponentially. These also occur on
develop and are outside the pass count. The two diagnostic differences for
`Lookup(Maybe(Errors(Bad)))` and polymorphic recursion through `loop`
are covered by the M5 checks below.

## Round 10 wide recursive types

The original 97 tests and three wide cases pass together (100 of 100).
Each wide case has 130 constructors with 1,000 Int fields each, plus
`More(Nest(List(a)))`. Run just these cases with
`node --test --test-isolation=none --test-name-pattern=wide lang/compiler/deep-structures.test.mjs`.

| Reproduction or control | Expected | Before (955e1cf) | After |
| --- | --- | --- | --- |
| `same(x) = x == x` over `Nest(Int)` | Preserve all field proofs followed by the actual argument proof | Stack overflow | Pass |
| Export given Generate, foreign result and error Json over Nest | Accept with empty grant and retain every Int in the payload | Stack overflow | Pass |
| Additional final field with a generator reading Database | Deny the empty grant with `CAPABILITY_EXCEEDED` | Stack overflow | Pass |

The develop comparison still covers 512 rejections, 360 accepted fixtures,
six controls and 135 bounded variants. The wide equality check also returned
the same report as develop in a separate comparison.

Run `npm run test:spreads` for the syntax check and its negative control.
Both `test:conformance` and `test:all` run it. The check covers all checker
modules and the other M4 passes listed in `scripts/call-spreads.test.mjs`.
It permits each documented fixed-size call once. Pass larger arrays as
values or use `appendAll` to preserve order without hitting the argument limit.

## M5 diagnostic precision (issue #49)

The same cumulative command runs the original 100 tests and three more.
Both reproductions remain rejected. The develop differential counts above
are unchanged.

| Reproduction | Before (4640f0c) | After |
| --- | --- | --- |
| Demanded Lookup over Maybe of a concrete error union | Missing | Denied |
| Recursive push of x and Box(x), switching left and right | Denied | Missing on left |
| Three-operation cycle with two wrappers per step | Denied | Missing on left |

The recursive controls also check a reachable read, and the first two
tests check that replacing the read with a pure operation still succeeds.
