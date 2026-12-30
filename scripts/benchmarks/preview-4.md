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

## C08 boundary and Unicode follow-up

A fresh rerun of 5866cf8 and the C08 candidate used the same Node 24.19.0 adoption suite. Three fresh processes per version balanced execution order after four warm-ups. Each mode contributed 36 measured, reference-checked results. Milliseconds below are pooled medians. Ratios divide by each run's handwritten JavaScript median.

| Operation | JS before / after | Batch before / after | Batch / JS before / after | Batch time change |
|---|---:|---:|---:|---:|
| Filter | 1.149 / 1.191 | 17.523 / 11.437 | 15.25 / 9.60 | −34.7% |
| Stable sort | 1.726 / 1.883 | 22.003 / 13.677 | 12.75 / 7.26 | −37.8% |
| Ranked search | 2.479 / 2.633 | 25.761 / 14.666 | 10.39 / 5.57 | −43.1% |
| Four fresh | 7.028 / 6.284 | 77.505 / 50.130 | 11.03 / 7.98 | −35.3% |
| Four prepared | 6.404 / 6.647 | 33.868 / 23.499 | 5.29 / 3.54 | −30.6% |
| Lowercase and NFC | 4.618 / 5.644 | 5.787 / 7.597 | 1.25 / 1.35 | +31.3% |
| Highlight | 5.800 / 5.982 | 34.160 / 16.993 | 5.89 / 2.84 | −50.3% |

Standalone normalisation slowed in the initial comparison, including the JS and ordinary paths. To investigate, run `node scripts/benchmarks/gallery.mjs /path/to/trusted-5866cf8 normalise` three times. This interleaves both batch compilers and the ordinary path in each process. The paired batch medians were 5.24 and 5.44 ms (+3.7%). C08 was faster in two processes and slower in one. Treat standalone NFC performance as unresolved.

C07 filtering spent 199 of 399 CPU self samples in own-property and shape checks. The C08 snapshot constructor keeps those checks. For fresh scalar map outputs the runtime can validate in place. Estimated cumulative allocations fell from 19.2 to 13.4 MB for filtering and from 75.6 to 54.1 MB for four fresh searches. Descriptor allocation remains visible at approximately 5.5 MB per filter call. Prepared queries still avoid more work when the source is stable.

C07 highlighting incurred 63 of 427 self hits in the scheduler operation and 25 in record registration. C08 expands small checked helpers and simple optional matches within the direct expression plan. Estimated allocations fell from 26.7 to 7.2 MB. Of 238 C08 hits, scalar slicing accounted for 30, result conversion for 26 in visit and registration for 16. Sampling cannot precisely separate inlined functions. The result still goes through record validation and copying.

The original synchronous mixed study at 100,000 rows fell from 1224.75 to 689.28 ms with preparation. Median peak process RSS fell from 494 to 356 MiB. The new JS median was 213.62 ms, making prepared execution 3.23 times as long. It still blocks the caller.

### C08 worker study

Run `node scripts/benchmarks/responsive.mjs` for the [worker protocol and method](../../lang/compiler/README.md#worker-and-boundary-evaluation). This is a separate comparison within C08. Both modes perform the same five queries, filter and ranking across two versions of the catalogue. Worker time includes fresh startup, chunked encoding of the synthetic inputs, transfer, validation, execution, result delivery and shutdown. Nine measurements per cell came from three fresh processes. Delays below use the largest callback gap in each run, sampled throughout with a 1 ms interval.

| Rows | Mode | Median elapsed ms | Median largest gap ms | Worst gap ms | Median peak RSS MiB |
|---:|---|---:|---:|---:|---:|
| 1,000 | Sync | 11.86 | 11.97 | 71.43 | 43 |
| 1,000 | Worker | 84.23 | 3.61 | 6.44 | 63 |
| 10,000 | Sync | 99.74 | 99.83 | 157.03 | 86 |
| 10,000 | Worker | 275.23 | 6.23 | 16.77 | 137 |
| 100,000 | Sync | 574.32 | 574.45 | 846.63 | 352 |
| 100,000 | Worker | 1190.59 | 70.80 | 110.44 | 552 |

At 100,000 rows, isolation cut the median largest callback gap by 87.7%. End-to-end time more than doubled and median peak process memory rose by about 200 MiB. The maximum measured worker process peak was 577 MiB. Serialization, scheduling and cloning still affect the caller. Use the worker selectively where this responsiveness trade-off fits the host budget. The results do not establish frame-rate guarantees or justify changing compiler defaults.

## C09 • Sharing validated lists

These synthetic trials compare C08 (b92b2c0) and C09 on Node 24.19.0. All measured outputs matched independent expectations. See the [reproduction commands](../../lang/compiler/README.md#snapshot-reuse-and-paired-trials). The new cold protocol includes the first import and ends after worker shutdown. Earlier worker measurements used a different warm-up protocol.

### Paired text and filter measurements

Each of three fresh processes cycled through all 24 orders after four warm-ups. Values are pooled medians of 72 calls per implementation.

| Lowercase and NFC, 2,500 strings | Process medians ms | Pooled ms | Ratio to JS |
|---|---|---:|---:|
| JS | 4.66 / 4.40 / 3.90 | 4.32 | 1.00 |
| C07 | 6.75 / 5.16 / 5.29 | 5.54 | 1.28 |
| C08 | 6.54 / 5.36 / 4.81 | 5.62 | 1.30 |
| C09 | 5.90 / 5.03 / 4.71 | 5.27 | 1.22 |

C08 took 1.35% longer than C07 in the pool and was faster in two processes. The previous 31% difference did not reproduce. Three processes leave small changes unresolved. Normalization semantics stay unchanged.

For 12,000 rows already encoded as JSON, parsing and filtering took JS 4.83 ms, C08 with separate parsing 15.14 ms (3.13×), C09 with separate parsing 16.96 ms (3.51×) and C09 with `prepareJSON` 7.61 ms (1.58×). Private parsed arrays allow in-place scalar conversion and exact key validation without another descriptor walk or copy. Existing object inputs still need full descriptor checks. Encoding existing objects adds cost and can change their semantics.

### Numeric keys and repeated text checks

The synthetic 4,000-label workload compares repeated lowercase checks, parsing and stable sorting with a pipeline that stores a numeric key and sorts once. Each worker prepares the rows once. Each cell has three fresh processes, four warm-ups and twelve timed calls per process. Direct JS uses the same fixed data in memory. Peak RSS is the largest process high-water mark including fixtures.

| Pipeline | C08 ms / JS ratio | C09 ms / JS ratio | Peak MiB C08 / C09 |
|---|---:|---:|---:|
| Repeated | 34.54 / 20.24× | 4.10 / 2.40× | 117 / 66 |
| Indexed | 26.00 / 15.23× | 4.97 / 2.91× | 125 / 68 |

JS took 1.71 ms and peaked at 44 MiB. C09 can directly evaluate bounded conditionals, integer comparisons and integer parsing with literal defaults. The indexed version allocates intermediate records and did not win here. The compiler preserves both sorts in the repeated pipeline. This fixture stayed below 256 MiB in both versions. It cannot certify a memory budget for other data or hosts.

### Worker stage timings

Three separate instrumented cold trials per version at 100,000 rows yielded these median milliseconds. Startup overlaps encoding. Medians do not sum to elapsed time.

| Stage | C08 | C09 |
|---|---:|---:|
| Worker launch through module load | 73.70 | 94.69 |
| Host JSON encoding in chunks | 156.50 | 181.38 |
| Request transfer and queue after readiness | 126.41 | 87.15 |
| Parsing | 216.10 | 124.96 |
| Snapshot validation and preparation | 620.83 | 109.64 |
| Execution including packing | 213.27 | 249.53 |
| Reply transport to handler entry | 106.31 | 4.95 |
| Host handling including reconstruction | 0.13 | 6.95 |
| Shutdown | 6.62 | 7.76 |

C09 prepares two catalogue versions once each. C08 also prepared the original for filtering and ranking separately. Large integer arrays travel in transferred buffers when every value fits signed 64 bits. Wider results retain exact values via structured cloning. Packing shifts some cost into execution.

### Cold and repeated operation

Each operation runs seven queries. Cold timings include import, startup, serialization, validation, responses and shutdown. Warm timings cover queries and responses on prepared data. JS uses trusted direct objects and copies both catalogues at setup. Cold cells use nine fresh processes. Warm cells pool three measured passes in each of three fresh processes after one warm-up. Gaps are the largest intervals between callbacks per operation. Process RSS includes the harness, reference data and results.

| Phase | Rows | Mode | Median ms | Ratio to JS | Gap ms median / worst | Peak RSS MiB median / max |
|---|---:|---|---:|---:|---:|---:|
| Cold | 1,000 | JS | 4.02 | 1.00 | 4.47 / 10.34 | 35 / 35 |
| Cold | 1,000 | C08 | 148.60 | 37.00 | 15.36 / 203.83 | 58 / 59 |
| Cold | 1,000 | C09 | 109.18 | 27.18 | 11.25 / 25.88 | 55 / 56 |
| Cold | 10,000 | JS | 18.78 | 1.00 | 18.91 / 28.85 | 47 / 47 |
| Cold | 10,000 | C08 | 265.37 | 14.13 | 7.55 / 22.26 | 102 / 111 |
| Cold | 10,000 | C09 | 157.82 | 8.41 | 8.46 / 87.20 | 82 / 89 |
| Cold | 100,000 | JS | 252.13 | 1.00 | 252.30 / 369.75 | 164 / 167 |
| Cold | 100,000 | C08 | 2116.85 | 8.40 | 66.51 / 298.61 | 461 / 476 |
| Cold | 100,000 | C09 | 806.70 | 3.20 | 42.60 / 80.18 | 330 / 331 |
| Warm | 1,000 | JS | 2.17 | 1.00 | 2.72 / 10.21 | 37 / 37 |
| Warm | 1,000 | C08 | 6.42 | 2.96 | 1.76 / 4.05 | 58 / 58 |
| Warm | 1,000 | C09 | 5.28 | 2.44 | 1.50 / 1.79 | 55 / 56 |
| Warm | 10,000 | JS | 24.20 | 1.00 | 24.50 / 64.32 | 59 / 59 |
| Warm | 10,000 | C08 | 30.87 | 1.28 | 2.63 / 4.73 | 112 / 112 |
| Warm | 10,000 | C09 | 26.89 | 1.11 | 2.54 / 6.04 | 92 / 92 |
| Warm | 100,000 | JS | 181.82 | 1.00 | 181.98 / 421.57 | 243 / 252 |
| Warm | 100,000 | C08 | 315.08 | 1.73 | 20.34 / 37.61 | 480 / 500 |
| Warm | 100,000 | C09 | 312.28 | 1.72 | 5.14 / 28.33 | 382 / 383 |

At 100,000 rows, cold time fell 62% and median process peak fell 28%. Warm throughput was nearly unchanged while the median largest callback gap fell 75%. The worst 10,000-row cold gap grew to 87 ms. These trials cannot establish a latency bound. Keep workers opt-in, reuse them across requests and measure callback tails and peak memory on the target host.
