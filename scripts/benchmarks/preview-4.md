# Cycle 02 assessment for an opt-in preview.4

**Draft decision.** Suitable for a bounded opt-in evaluation of pure collection operations. Keep ordinary generation as the default. Hold general adoption on latency-sensitive paths. This assessment changes no version, pin, tag or release status.

The compiler under test is 1762b6d. The [measurement procedure](../../lang/compiler/README.md#adoption-measurements) and [adoption guide](../../docs/adoption.md#evaluate-batch-mode-on-a-pinned-compiler) describe the fixtures and rollback. These are synthetic results from one Linux environment with Node 24.19.0. They establish neither application performance nor production memory requirements.

## Mixed workloads and responsiveness

Every run prepares or converts inputs, searches across two catalogue versions, filters and ranks. The JavaScript version snapshots both catalogues. Fresh batch converts inputs on every call. Prepared batch reuses one snapshot for each catalogue's searches. Three fresh processes per cell each ran one warm-up and three timed operations. Times and queued callback delays are pooled medians. Peak RSS shows the median and maximum of three process high-water marks, including test infrastructure.

| Rows | Mode | Time ms | Callback wait ms | Worst wait ms | Peak RSS MiB median / max |
|---:|---|---:|---:|---:|---:|
| 1,000 | JS | 2.31 | 2.36 | 4.54 | 36 / 36 |
| 1,000 | Default | 76.56 | 77.44 | 134.94 | 82 / 97 |
| 1,000 | Fresh batch | 49.91 | 49.99 | 99.27 | 86 / 89 |
| 1,000 | Prepared batch | 29.97 | 37.20 | 91.35 | 83 / 87 |
| 10,000 | JS | 24.81 | 25.45 | 44.27 | 62 / 69 |
| 10,000 | Default | 456.34 | 456.73 | 640.32 | 193 / 197 |
| 10,000 | Fresh batch | 189.37 | 189.56 | 266.26 | 220 / 220 |
| 10,000 | Prepared batch | 185.35 | 185.50 | 501.92 | 208 / 210 |
| 100,000 | JS | 164.54 | 164.67 | 227.86 | 271 / 272 |
| 100,000 | Default | 6053.32 | 6057.05 | 8278.27 | 581 / 713 |
| 100,000 | Fresh batch | 1952.98 | 1953.17 | 2268.02 | 701 / 703 |
| 100,000 | Prepared batch | 1679.70 | 1679.81 | 2143.95 | 705 / 709 |

Prepared batch saved about 14% over fresh batch at 100,000 rows. At 10,000 rows the median gap was only 2% and the worst observed wait increased. Avoid promising a crossover size. Prepared batch retained a substantial CPU cost and showed higher median peak RSS than default at 100,000 rows. This mixed workload includes multiple complete traversals and concurrent snapshots. It does not isolate a retained-memory leak or predict the cost of a single query.

## Seven workload comparison

Pooled medians in milliseconds across 36 measured rounds per mode with reference equality throughout. Ratios divide unrounded Cork medians by JS medians. Inputs are 12,000 tiles or 2,500 Unicode titles. The prepared comparison charges JS and batch for one snapshot each. Default uses four ordinary calls. JS starts with trusted values while Cork validates the host boundary.

| Workload | JS ms | Default ms | Batch ms | Default / JS | Batch / JS |
|---|---:|---:|---:|---:|---:|
| Filter | 0.968 | 58.099 | 29.025 | 60.02× | 29.98× |
| Stable sort | 1.429 | 84.755 | 24.436 | 59.31× | 17.10× |
| Ranked search | 2.490 | 82.671 | 37.452 | 33.20× | 15.04× |
| Four fresh queries | 6.551 | 308.261 | 134.283 | 47.05× | 20.50× |
| Four queries with preparation | 7.455 | 302.614 | 91.592 | 40.59× | 12.29× |
| Lowercase and NFC | 6.007 | 16.818 | 10.806 | 2.80× | 1.80× |
| Normalise, locate and highlight | 4.837 | 78.207 | 36.546 | 16.17× | 7.56× |

Compare modes within each row. JIT warm-up, allocation and garbage collection can affect absolute times across rows. The timing gap includes conversion, validation and execution. Attribution requires separate profiles.

## Conditions for a candidate

* Keep the feature explicit and reversible. Require zero changes in both compatibility baselines, identical default artifacts, passing strict host tests and independent output equality. Treat timing thresholds as regression signals only.
* Use small synchronous batches or isolated workers under measured latency and memory budgets. Measure transfer time and snapshot replacement inside the intended host. Test cancellation between chunks and enforce stable global ordering.
* Before broader adoption, replicate on another machine and test sustained refreshes under concurrent load. Measure live memory after readers release old snapshots. Prioritise filtering, per-item calls and repeated text conversion. The observed JS gap rules out a general performance parity claim.
* No version bump, publication or deployment is proposed by this assessment. A release decision and any application trials require separate review.

## C07 follow-up on batch execution

The tables above describe the earlier compiler. C07 reran the same synthetic adoption study against 2044cc2 and the candidate on Node 24.19.0, with separate sets of fresh processes. Both sets checked every timed result against independent expectations. Reproduce from each checkout with the timing and scale commands in the [measurement procedure](../../lang/compiler/README.md#adoption-measurements). For CPU and allocation samples use the candidate's `node scripts/benchmarks/gallery-profile.mjs`, once with a trusted path to 2044cc2 and once without an argument.

### Complete calls

Milliseconds are pooled medians across 36 measured calls per cell. Ratios divide by the JS median from the same run. JS and ordinary timings varied between runs despite unchanged implementations. Comparisons are descriptive.

| Operation | JS before / after | Ordinary before / after | Batch before / after | Batch / JS before / after | Batch time reduction |
|---|---:|---:|---:|---:|---:|
| Filter | 1.042 / 1.298 | 58.654 / 69.865 | 29.235 / 18.381 | 28.05 / 14.16 | 37.1% |
| Stable sort | 1.658 / 1.696 | 97.723 / 101.099 | 26.204 / 19.723 | 15.81 / 11.63 | 24.7% |
| Ranked search | 2.086 / 2.812 | 77.295 / 94.802 | 33.961 / 21.137 | 16.28 / 7.52 | 37.8% |
| Four fresh | 6.521 / 7.003 | 292.238 / 267.129 | 131.435 / 69.740 | 20.16 / 9.96 | 46.9% |
| Four prepared | 6.584 / 7.081 | 264.790 / 318.232 | 76.235 / 38.746 | 11.58 / 5.47 | 49.2% |
| Lowercase and NFC | 4.110 / 5.328 | 19.045 / 21.643 | 9.095 / 6.947 | 2.21 / 1.30 | 23.6% |
| Highlight | 6.840 / 7.005 | 75.345 / 76.991 | 39.518 / 37.071 | 5.78 / 5.29 | 6.2% |

### What the profiles show

The inspector sampled twelve batch calls per workload separately from wall-clock measurements. Estimated MB are cumulative allocations per complete operation including short-lived objects. Self hits are samples in a function, with different totals per profile. Inlining and anonymous frames limit exact attribution.

| Operation | Estimated allocated MB before / after | Baseline CPU evidence |
|---|---:|---|
| Filter | 54.3 / 19.3 | 185 of 719 hits in shape, own and visit, 122 in operation, 136 in GC |
| Sort | 32.6 / 20.0 | 201 of 425 in shape, own and visit, 35 in sort_by |
| Ranked search | 58.4 / 19.9 | 215 of 687 in shape, own and visit, 122 in operation |
| Four fresh | 217.5 / 75.4 | 586 of 1,825 in shape, own and visit, 287 in GC |
| Four prepared | 164.0 / 24.2 | 252 of 1,083 in operation, 168 in shape, own and visit |
| Normalise | 6.9 / 3.0 | 59 of 108 in lowercase and NFC primitives |
| Highlight | 31.2 / 26.5 | 64 of 403 in operation, 45 in lowercase and NFC, 18 in operator |

The original filter crossed the scheduler for the predicate, lowercase, text index and option test, then mapped hits through another callback. It counted scalar positions even when only membership mattered. Direct built-in pipelines remove those calls and use substring presence. The updated filter still spent 101 of 284 self hits in shape and own. Descriptor access alone accounted for an estimated 6.5 MB. Host validation, exact key checks and copying remain substantial costs compared with trusted JS inputs.

Stable sorting still evaluates the key once per row. Direct callbacks avoid scheduled projections. Repeated searches previously allocated about 85 MB in anonymous frames even when prepared. Reusing the snapshot avoids repeated input conversion, while direct evaluation also reduces per-query work. Highlighting still executes user functions, matches options, slices scalar text and constructs records. Its process medians ranged from 28.7 to 47.5 ms after the change versus 37.5 to 42.5 ms before. The small pooled movement does not establish a reliable speedup.

### C07 mixed workload

Three processes per cell, one warm-up and three timed operations each. Callback waits and elapsed times are pooled medians. Peak RSS is the median of process high-water marks and includes fixtures and reference checks.

| Rows | Batch input | Time ms before / after | Callback wait ms before / after | Peak MiB before / after |
|---:|---|---:|---:|---:|
| 1,000 | Fresh | 40.77 / 17.45 | 42.44 / 18.66 | 85 / 46 |
| 1,000 | Prepared | 29.99 / 11.85 | 30.06 / 11.92 | 84 / 48 |
| 10,000 | Fresh | 233.29 / 112.96 | 233.42 / 113.11 | 220 / 113 |
| 10,000 | Prepared | 171.33 / 104.39 | 171.54 / 108.02 | 209 / 129 |
| 100,000 | Fresh | 2317.62 / 1486.63 | 2319.37 / 1486.81 | 702 / 502 |
| 100,000 | Prepared | 1882.36 / 1078.35 | 1882.64 / 1078.54 | 703 / 494 |

At 100,000 rows, prepared batch took 6.15 times the current JS median of 175.40 ms. The longest observed prepared callback wait fell from 2256 to 1285 ms. Repeated scans, sorting and ownership copies still run synchronously. Lower allocation pressure cannot guarantee responsiveness. The recommendation remains limited opt-in evaluation with worker isolation for costly global operations.
