# Review council assessment · Cycle 02 through C27

[Current C27 assessment and adoption boundaries](#c27-decision)

**Recommendation — proceed only to a controlled, opt-in preview.4 evaluation candidate if separately approved.** Keep ordinary compilation as the default. Hold release and automatic adoption. This assessment grants no authority to tag, distribute, change application pins or deploy. The numbers below are local synthetic evidence on Node 24.19.0, Linux. They cannot establish production equivalence or an application speedup.

## Admission and rollback

1. Pin both compilers and capture a clean baseline. Use a disposable checkout, independent expected results and a separate generated directory. Compare every public output, order and failure before comparing performance. Keep ordinary output byte-identical.
2. Start with a pure operation. Use fresh batch for a single call, prepared snapshots when repeating queries on unchanged data and worker isolation when caller responsiveness matters. Prefer direct batch calls over preconverting inputs twice. Use `fromMany` when a caller needs a validated copy.
3. For global order or filtering, supply lazy complete JSON records or pages to a single prepared snapshot. Publish only after successful completion. Use independent partitions only when earlier results can safely be consumed before a late failure. Supply upstream cancellation and release snapshots and workers in `finally`.
4. Exclude hard deadlines, giant pre-existing strings in a 256 MiB budget and untested input distributions. Stop on any behavioural difference, partial publication, stalled cleanup, compatibility change, repeated timing breach or memory-budget failure. Keep the failing reproduction locally.
5. Roll back by stopping submissions, cancelling producers, releasing snapshots and closing workers. Restore the earlier compiler pin, lockfile and ordinary host entry point. Regenerate the entire output tree from the original source at that pin without `--batch`. Never mix worker and runtime versions. Repeat clean generation, contract checks and the independent behavioural suite before adoption resumes.

## Evidence standard

Compare C18 (`26a5d3a`) to C21 (`403d155` code). Follow [the compiler measurement guide](../../lang/compiler/README.md#adoption-measurements). Keep raw JSONL private. Use CPU affinity, fresh processes, balanced orders, same-build copies and two independent blocks. Run `confirm.mjs` separately with `--records` and `--stress`. Timing confirmation requires an increase beyond both 10% and the control spread in two blocks with at least four of six paired increases per block beyond that limit. The search harness uses its own 5% rule and reversed module loading. An inconclusive result remains an open question. Each bounded candidate peak must independently meet 256 MiB.

The checker now points to a reserved `end` or `cleanup` binding on an existing layout failure and suggests renaming it. Genuine unmatched endings retain their block guidance. The existing pair diagnostic already suggests a named record. Tests exercise both the signature and the return expression.

## Throughput and latency

Pooled medians in milliseconds include fresh-process variation. The two ranking matrix runs cover 10,000 and 100,000 rows with five cardinalities each. The 100,000-row workload retains the prepared ranking advantage. At 10,000 rows and 1,024 distinct ranks it took 1.29× JS.

| Operation | JS | C18 | C21 | C21 / JS |
|---|---:|---:|---:|---:|
| Ordinary-object filter | 2.04 | 9.19 | 9.95 | 4.88 |
| Fresh ranked search | 3.52 | 11.22 | 11.33 | 3.22 |
| Four fresh queries | 8.88 | 38.99 | 37.52 | 4.22 |
| Four prepared queries | 9.16 | 15.24 | 15.19 | 1.66 |
| Prepared ranking, 100,000 rows and 257 ranks | 27.14 | 9.70 | 10.12 | 0.37 |

Filter time rose 8.3%. Its paired block ratios were 1.027 and 1.141 against controls of 1.183 and 1.134. The four-fresh comparison also remained inconclusive. Neither ranked search nor prepared queries showed sustained slowdown.

Archive confirmation measured synchronous ingestion at 516.40 → 492.35 ms and asynchronous ingestion at 573.25 → 477.24 ms. C19's direct comparison against C18 went the other way for asynchronous records. Count the reduction of two promises per async pull as reproducible. Leave the throughput gain open. Global page time rose 533.43 → 585.38 ms and independent chunk time rose 495.10 → 559.22 ms. Both increases reversed in the second block.

| Worker environment | Elapsed ms | Gap p50 | p95 | p99 | Max | Peak MiB | Copy p95 |
|---|---:|---:|---:|---:|---:|---:|---:|
| Two CPUs | 14.35 | 2.14 | 11.05 | 37.25 | 43.96 | 93.76 | 9.99 |
| One CPU | 11.60 | 2.14 | 11.35 | 17.95 | 21.18 | 96.00 | 11.74 |
| One CPU plus synthetic contention | 19.91 | 5.27 | 13.61 | 36.02 | 41.64 | 95.71 | 16.61 |

Under contention C18 measured p95 15.27 and p99 27.35 ms. In a separate C21 probe, five of eight contended tail intervals spent more than half their time waiting for scheduling. Four overlapped a host GC event. The categories can overlap. These observations cannot establish a single cause.

## Bounded memory and independent references

The forward/reverse Archive runs measured 209.9 MiB global pages, 165.8 MiB partitions and 214.3 MiB synchronous rows. Across the separate automated candidate runs the respective peaks were 216.36, 168.08 and 214.60 MiB, with asynchronous records reaching 220.69 MiB. Whole-message input reached 380.1 MiB and splitting a pre-existing giant string reached 316.5 MiB. Neither qualifies. Budget conclusions are fixture-specific.

| Workload | First JS / C18 / C21 ms | Confirmation pool C18 / C21 ms | Highest C21 MiB across both methods |
|---|---:|---:|---:|
| Unicode | 1315.5 / 642.4 / 972.0 | 740.6 / 824.8 | 210.9 |
| Negative search | 416.0 / 590.8 / 811.9 | 604.9 / 663.5 | 211.52 |
| Large delivery | 450.0 / 668.3 / 534.1 | 872.0 / 956.2 | 213.98 |
| Stable ties | 350.5 / 672.3 / 612.0 | 850.8 / 804.7 | 207.82 |

All four confirmation **timings were inconclusive**. The first run used three fresh processes per arm with an independent JS implementation. The two confirmation blocks used six fresh processes per arm each, verified every returned identifier and included a candidate copy in the second block. Unicode and large delivery warrant investigation because the candidate median rose in both blocks. The negative and stable-ties effects changed direction between blocks. No bounded peak breached the cap.

## Conversion and cancellation

The cumulative bulk conversion comparison measured 62.27 → 40.67 ms for 25,000 records, versus 59.50 for the candidate copy and 1.90 for the trusted mapper in the candidate process. Use [the dedicated C20 comparison](preview-4.md) for allocation evidence. Caller-owned objects still require shape, descriptor, numeric and Unicode checks. Preserve first-error order and output ownership before optimising any further.

Repeated asynchronous preparation reduced promise initialisations from 82,190 to 65,804 for 8,192 records. One abort listener stayed active per iterator. No listener remained at completion. Cancellation tests cover a stalled source, late rejection, shutdown, abort during a pull, both sides of the 128-row boundary, throwing result accessors and subsequent worker reuse. A synchronous producer can still block its caller.

In a separate local probe, measure elapsed time around each worker JSON parse and each validation plus push inside `appendRows`. Sum by snapshot, then take medians over six fresh processes for the async producer. Instrumented C21 medians were 6.17/3.66 ms for 8,192 rows with 64 characters of padding, 11.37/3.90 ms with 1,024 characters and 14.75/0.57 ms for 1,024 rows with 16,384 characters. The first two inputs required 64 transfers each and the last required 16. Timers add overhead. Parsing private JSON and validating caller-owned objects have different cost profiles. No throughput guarantee follows from lower promise counts.

## Verification

The full offline suite passed, including 319 core tests, 40 strict workflows, seven performance gates, confirmation controls, 270 playground examples, site build and browser checks, editor and pilot tests. Both compatibility baselines matched with zero differences (451 mainline and 455 pilot). All 256 ordinary generated fixture files matched C18 with source maps both on and off.

## Independent follow-up and decision

After the other local jobs finished, the same two-CPU worker comparison gave 11.50 → 11.41 ms elapsed versus JS 10.84 ms. Candidate gaps were 1.83/5.86/8.70/8.99 ms (p50/p95/p99/max) with 96.57 MiB peak. Baseline p95 was 6.96 ms and candidate-copy p95 was 7.00 ms. The earlier p95 increase reversed. Retain both results and exclude latency guarantees.

A second complete stress confirmation without the concurrent suite classified all four timings as showing no sustained slowdown. Pooled C18 → C21 times in ms were Unicode 461.3 → 472.5, negative 390.0 → 393.4, large 501.4 → 477.8 and ties 545.1 → 455.0. Corresponding candidate peaks including copies were 216.41, 202.59, 214.40 and 207.59 MiB. The first comparison remains evidence of uncertainty under changing machine load.

**Remaining blockers for broader adoption** include the cost of checking ordinary records, variable tail latency and the high-water mark of whole-string producers. Require independent opt-in compatibility trials and a separate approval decision before any release. Prioritise ordinary array shape checks, record descriptor construction and workload-specific tail budgets next.

## C22 addendum — verifier correctness and controls

A six-line synthetic module exporting `runtime` returned 7n under ordinary execution but failed both fresh verification modes with a duplicate JavaScript export. Verification now carries its internal names in a separate namespace. Tests execute the public export, check correct assertions and deliberately fail incorrect ones in ordinary and summary verification for `runtime`, `checks` and `definitions`. No source migration is required. Restoring the prior checker can reintroduce the collision.

C21 and C22 matched byte for byte across 256 ordinary and 340 opt-in fixture outputs including both source-map settings. Both contract sets matched (451 and 455). This supplies a same-output control. On 25,000 records, bulk conversion moved from 42.06 to 45.63 ms with a 48.84 ms candidate copy. Filtering, search, four fresh and four prepared queries took 5.09×, 3.11×, 3.63× and 1.58× JS. Ranking 100,000 rows with 257 distinct ranks took 8.86 ms versus 21.43 in JS. At 100,000 distinct ranks the values were 30.18 and 51.85 ms.

Isolated callback p95 was 6.62 ms. With deliberate contention it was 18.07 ms versus 14.11 previously and 15.30 for the candidate copy. Global pages peaked at 221.48 MiB across confirmation blocks. All bounded fixtures stayed within budget. Whole and split pre-existing inputs reached 379.7 and 315.7 MiB. Stable ties and several Archive timings were inconclusive. The identical outputs demonstrate why timing changes alone cannot establish compiler causation.

Private local component substitutions on the synthetic bulk fixture reduced 45.06 to 33.96 ms and 46.23 to 31.35 ms when ordinary array and field reads shared the guarded approach already used for prepared lists. Reusing an output descriptor alone was inconsistent. Test proxy trap order, mutating earlier elements, accessor rejection and ownership before adopting either change.

## C23 addendum — ordinary host copies

The opt-in bulk converter checks each ordinary slot and scalar field for ownership and getters immediately before reading. It falls back to descriptors for proxies, missing proxy detection and ambiguous reads. Exact keys, hidden fields, symbols, value validation and independent host output descriptors remain mandatory. A proxy test changes a later array slot to an accessor before it is read. No getter executes.

| 25,000 items | C22 | C23 | Candidate copy | Trusted JS |
|---|---:|---:|---:|---:|
| First pooled median ms | 45.67 | 31.18 | 28.45 | 2.25 |
| Independent repeat ms | 47.85 | 28.39 | 25.88 | 2.04 |

The repeat still cost 13.9× the trusted mapper. Twelve bulk calls allocated an estimated 311.8 → 119.0 MiB, then 311.1 → 118.3 MiB in reverse profiling order. This removes temporary descriptors while preserving the independent writable copies. The next profile target is final record construction.

Filtering rose from 8.73 to 9.37 ms (5.28× JS). A focused repeat measured 9.44 → 9.84 ms. The two confirmation blocks were inconclusive. Keep monitoring this path. Ranked search, four fresh and four prepared queries measured 3.09×, 3.87× and 1.72× JS. Prepared ranking at 100,000 unique keys measured 39.57 ms versus 40.79 previously and 71.35 in JS. At 10,000 unique keys it took 3.09 ms versus 2.73 in JS.

The isolated worker callback p95 measured 6.37 ms and the contended p95 was 12.42 ms. The contended p99 reached 42.57 ms. No latency guarantee is proposed. All bounded confirmation peaks stayed below 217 MiB. Stress timing remained inconclusive for Unicode, negative search and stable ties. Ordinary outputs (256 files) and both compatibility sets were unchanged. Roll back by rebuilding with C22.

## C24 addendum — page cancellation and memory

The opt-in worker accepts an optional abort signal for `preparePages` and `chunks`. Tests exercise a stalled next read, stalled return, late rejection, paused delivery, signal disposal, iterator hooks, backpressure, shutdown and subsequent reuse. Earlier chunks can have visible effects. Use global preparation and wait for success when publication must be atomic. Supply the same signal upstream. Cancellation cannot preempt synchronous work. To roll back, remove the extra arguments, keep upstream cancellation and regenerate all files at C23.

Two independent [window studies](../../lang/compiler/README.md#projection-window-study) used twelve fresh processes per mode per study. Each worker handled 1,000 then 1,950 then 7,000 synthetic Unicode records. The last case used empty labels, short fallback text and 4,096 padding characters per record. Times below include serialization and delivery. Memory is process high-water RSS over the sequence.

| Mode | 7,000 rows median ms, first / repeat | Peak MiB, first / repeat |
|---|---:|---:|
| JS pages | 608.4 / 443.6 | 78.7 / 78.6 |
| Global records | 320.8 / 303.9 | 205.1 / 211.0 |
| Global pages of 64 | 433.4 / 373.1 | 193.2 / 201.0 |
| Independent chunks of 16 | 446.2 / 346.8 | 126.4 / 126.9 |
| Independent chunks of 64 | 346.9 / 366.4 | 140.2 / 141.5 |
| Independent chunks of 256 | 339.1 / 263.6 | 191.2 / 196.6 |

At 1,000 rows, 64-row chunks cost 16.5 and 17.4 ms versus 9.5 and 7.0 in JS. At 1,950 they cost 53.7 and 57.3 ms versus 85.5 and 63.2. Smaller windows consistently reduced high-water memory on the wide case. The timing trade-off varied. Check partition independence before choosing a window and keep global ranking on a single snapshot.

For 100,000 rows at 257 ranks, C23 → C24 measured 10.18 → 10.75 ms versus 28.75 in JS. At 100,000 distinct ranks the comparison was 42.59 → 41.14 ms versus 67.91 in JS. Across the four benchmark modules the only generated changes relative to C23 were the worker and its declaration. In-process filtering and four prepared timings still rose about 12% in that comparison. Neither met the confirmation rule.

The first stress confirmation measured Unicode 669 → 569 ms, negative search 556 → 519, large delivery 638 → 852 and stable ties 763 → 659. Large delivery was inconclusive. The separate three-process comparison measured C24 delivery at 619 ms. Whole messages and split giant strings remained over budget at 380.0 and 320.4 MiB.

## C21 to C24 decision

**Recommend a separately approved, synthetic, opt-in evaluation only.** Keep ordinary compilation as the default. Do not select a general window size, promise deadline compliance or adopt whole-string processing under a 256 MiB budget. Require independent compatibility trials before a release decision. No application pins changed.

The isolated cumulative comparison used the C21 compiler and C24 code at `9b85c67`. Every result matched the independent reference.

| Operation | C21 ms | C24 ms | Trusted JS ms | C24 / JS |
|---|---:|---:|---:|---:|
| Flat record copies | 37.37 | 24.09 | 2.28 | 10.54 |
| Ordinary filter | 7.84 | 8.92 | 1.54 | 5.81 |
| Ranked search | 9.90 | 9.64 | 3.09 | 3.12 |
| Four fresh | 33.37 | 34.13 | 8.04 | 4.24 |
| Four prepared | 14.17 | 13.90 | 8.63 | 1.61 |

Ratios use unrounded samples. Copying improved by 35.5% and the candidate copy measured 25.49 ms. The trusted JS mapper omits boundary guarantees. The broader filter increase warrants further profiling. A focused repeat measured 6.10 → 6.18 ms versus JS 1.09. Neither comparison establishes a general filtering improvement.

The initial C23 → C24 confirmation measured async records at 416 → 471 ms, then 428 → 377 in an independent repeat. Global pages measured 412 → 450 and 520 → 529. Independent chunks measured 443 → 506 and 352 → 377. Neither global nor chunk timing cleared both noise controls. Contended callback p95 increased from 13.69 to 19.90 ms initially and fell from 12.07 to 10.28 on repeat. Contended p99 increased in both runs, 18.56 → 53.56 and 24.57 → 33.90. Prioritise this tail risk alongside filtering. Every bounded fixture stayed within budget.

All 256 ordinary fixture outputs matched C21. C24 passed 324 core tests, 40 strict workflows, 270 offline examples, seven performance gates and both compatibility sets with zero differences. Keep the existing rollback procedure and restore the earlier worker call signatures before reverting the compiler.

## C25 addendum — callback tails and host-call fidelity

The steady mixed-query workload prepares two snapshots before timing. No cancellation listener runs during its timed calls. Each attribution arm uses six fresh processes and 24 iterations per process. Report p99 of the largest heartbeat gap per iteration. With only 144 gaps, this is the second-largest observation. It is sensitive to scheduling.

| Single-CPU synthetic contention | C23 p99 ms | C24 p99 ms | C24 copy p99 ms |
|---|---:|---:|---:|
| Initial historical replay | 31.25 | 52.83 | 20.82 |
| Independent repeat | 46.90 | 21.45 | 20.95 |
| Second repeat | 33.14 | 29.77 | 25.00 |

An incomplete replay spanning a probe change failed its message-count assertion and was excluded. In the last repeat, swapping in the C23 worker gave 33.65 ms, substituting the C23 runtime gave 40.57 and shifting runtime source offsets gave 28.20. Structured cloning instead of typed transfer raised elapsed time from 21.55 to 32.91 ms. Retain the current transfer path. There is no consistent evidence for a cancellation-induced p99 regression.

The new diagnostic probe clips message intervals to the worst gap per iteration. In the C25 same-output comparison, all eight contended probe tails spent more than half the gap waiting for scheduling. Four overlapped a host GC event. Median overlap was 7.48 ms sending, 1.26 in the worker, 9.09 delivering and 0.03 reconstructing. Worker and delivery intervals include waiting. These are separate medians and overlap the scheduler and GC measurements. Keep hard deadlines out of the evaluation.

A separate compatibility test exercises JavaScript receiver resolution, method lookup, missing methods, argument evaluation and receiver binding in both modes. Keep these semantics in handwritten adapters. This test establishes an ordering requirement without demonstrating a compiler defect.

C25 matched all 256 ordinary and 340 batch fixture outputs byte for byte against C24. The first automated large-delivery comparison nevertheless failed its timing gate at 740 → 1,040 ms. The unchanged isolated repeat passed the gate at 486 → 532 ms with an inconclusive timing classification. A separate direct comparison gave 530 → 464 ms. Retain the initial failure. Machine-load sensitivity limits attribution, and the gate remains unchanged. Both bounded memory evaluations passed.

A 131,072-element packing substitution measured 0.61 ms for the existing signed round trip versus 0.81 for explicit range comparisons and 0.67 for signed-width casting. Neither alternative justified replacing the current code. In two focused filtering comparisons, specialising successful scalar reads reduced 8.84 → 8.17 and 6.02 → 5.61 ms. Changing array key enumeration alone did not consistently help. Investigate the scalar change independently.

## C26 addendum — specialised successful scalar reads

Only opt-in generated readers for small flat lists changed. Each field takes the existing guarded data path, then checks the declared scalar directly. Invalid inputs retain the original indexed diagnostic before later fields are read. Tests cover throwing proxy reads, malformed Unicode, exact large BigInts, unsafe numbers, hidden keys and proxy trap counts. Restore C25 and rebuild the entire batch module to roll back.

| Pooled operation | C25 ms | C26 ms | JS ms | C26 / JS |
|---|---:|---:|---:|---:|
| Ordinary filtering | 7.72 | 7.59 | 1.64 | 4.63 |
| Ranked search | 8.61 | 8.18 | 2.76 | 2.97 |
| Four fresh | 33.77 | 30.59 | 7.99 | 3.83 |
| Four prepared | 13.55 | 13.44 | 8.41 | 1.60 |

Focused ordinary filtering measured 6.60 → 5.76 ms and 6.19 → 5.68 ms. Benefits varied across harnesses. Repeated-query allocation sampling measured 204.84 → 203.85 MiB, while filtering rose from 51.17 to 55.24 MiB. No general allocation improvement is established. Caller-owned array validation and record construction remain material. Alternative output descriptor allocation and array key enumeration did not yield consistent gains.

Prepared 100,000-row ranking with 257 distinct ranks measured 10.21 → 10.14 ms versus JS 28.32. With 100,000 unique keys the pooled result increased from 34.06 to 37.70 ms versus JS 58.36. Individual comparisons moved in opposite directions (30.40 → 36.30 and 39.56 → 38.91). Retain that risk.

All confirmation gates passed, including large delivery at 884 → 699 ms. Contended callback p99 was 21.06 ms versus 29.76 previously and 22.86 in the candidate copy. Seven of eight sampled tails spent over half their interval waiting for scheduling. Ordinary outputs (256 files), both compatibility sets, 326 core tests and 40 strict workflows passed. Keep the opt-in boundary.

## C27 decision

**Recommend a separately authorised evaluation candidate.** Ordinary compilation remains the default. Do not approve general adoption, a release or any pin changes on this evidence. Preserve the admission and rollback steps above. Treat wide Unicode pages of 512, giant whole strings, strict latency targets and workloads without an independent behavioural reference as out of scope for a constrained evaluation.

The C24 → C27 comparison used the C24 baseline at `33c5538`, Node 24.19.0, pinned CPUs, fresh processes, balanced loading and identical-build controls. All times are pooled milliseconds. Filtering benefited more in focused comparisons than in the mixed comparison. Four fresh queries were essentially unchanged. The typed host-copy operation did not change in these cycles. Its medians illustrate ordinary variation between builds.

| Operation | JS | C24 | C27 | C27 / JS |
|---|---:|---:|---:|---:|
| Filter | 1.67 | 7.67 | 7.43 | 4.45 |
| Ranked search | 3.08 | 9.94 | 9.80 | 3.18 |
| Four fresh | 8.43 | 33.20 | 33.22 | 3.94 |
| Four prepared | 8.39 | 13.64 | 12.87 | 1.53 |
| Rank 100,000 rows, 257 keys | 26.43 | 10.24 | 10.10 | 0.38 |
| Rank 100,000 rows, unique keys | 58.64 | 33.73 | 34.91 | 0.60 |

At 10,000 unique keys the prepared result cost 2.51 ms versus JS 2.23. Do not assume ranking wins at smaller sizes. Initial automated comparisons measured global pages at 477 → 426 ms, independent chunks at 500 → 408, synchronous records at 658 → 562 and async records at 567 → 487. These estimates are environment-sensitive. Whole input peaked at 380.0 MiB and pre-existing split input at 312.8 MiB. Keep using lazy input where memory matters.

### Worker latency

| Environment | C24 p99 | C27 p50 | p95 | p99 | Max | Copy p99 | C27 elapsed | Peak MiB |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Isolated | 10.19 | 2.00 | 6.88 | 16.07 | 23.40 | 13.31 | 13.45 | 94.79 |
| Contended | 34.31 | 5.01 | 18.72 | 44.15 | 44.17 | 19.55 | 17.44 | 96.40 |
| Contended repeat | 43.81 | 5.26 | 12.21 | 21.26 | 27.36 | 29.15 | 18.43 | 94.96 |

The contended direction reversed. Scheduler wait exceeded half the gap in eight of eight diagnostic tails and seven of eight on repeat. Four in each run overlapped host GC. Median overlap with reconstruction was 0.04 and 0.03 ms. The current evidence does not justify changing worker cancellation or packing. Keep measuring under workload-specific CPU pressure.

### Preparation and delivery

The 131,072-identifier case at 128 rows per page took 487 and 624 ms preparing the input versus 24 and 28 ms executing and returning the query in the first two diagnostic studies. Serialization took 113 and 121 ms, sending through receipt 122 and 173, JSON parsing 71 and 95, validation and append 36 and 46, and acknowledgements 62 and 92. Result reconstruction took 4.22 and 3.23 ms. These are elapsed medians. Follow the [phase study procedure](../../lang/compiler/README.md#separate-preparation-from-result-delivery) and avoid summing overlapping measurements.

| Unicode rows per page | Control median ms, first / repeat | Control peak MiB, first / repeat | Highest instrumented MiB |
|---|---:|---:|---:|
| 32 | 522 / 517 | 191.26 / 192.28 | 192.11 |
| 128 | 428 / 557 | 210.78 / 216.12 | 211.62 |
| 512 | 481 / 390 | 252.53 / 252.36 | 257.45 |

One supplemental 512-row diagnostic exceeded 256 MiB at preparation. The unmodified controls leave under 4 MiB of headroom. Exclude that setting. The two standard 128-row stress confirmations passed. Large delivery measured 767 → 693 ms and then 469 → 471 with the latter timing inconclusive. The separate 7,000-record projection with 16-row independent chunks peaked at 126.7 and 129.4 MiB. Use small independent windows only when partial results are acceptable.

**Verification and next decision.** All 256 ordinary outputs matched C24. C27 passed 326 core tests, 40 strict workflows, seven performance gates, 270 offline examples and the 451 and 455 contract sets without differences. Prioritise reducing producer serialization and transfer costs within a byte budget. Require independent confirmation of both memory headroom and exact behaviour before widening adoption.
