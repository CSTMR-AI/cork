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
