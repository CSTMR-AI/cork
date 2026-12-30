# Cycle 02 assessment for an opt-in preview.4

[Read the latest C21 council assessment](council-cycle-02.md) for the cumulative evidence, restrictions and rollback plan.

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

Each of three fresh processes cycled through all orders for 24 rounds after four warm-ups. Values are pooled medians of 72 calls per implementation.

| Lowercase and NFC, 2,500 strings | Process medians ms | Pooled ms | Ratio to JS |
|---|---|---:|---:|
| JS | 5.23 / 4.60 / 4.15 | 4.616 | 1.00 |
| C07 | 6.55 / 5.63 / 5.06 | 5.380 | 1.17 |
| C08 | 5.87 / 5.38 / 4.92 | 5.515 | 1.19 |
| C09 | 5.66 / 5.63 / 5.29 | 5.515 | 1.19 |

The C08 pooled median exceeded C07 by 2.5%, yet C08 was faster in 38 of 72 pairs with a median paired ratio of 0.998. The previous 31% difference did not reproduce. Three processes leave small changes unresolved. Normalization semantics stay unchanged.

For 12,000 rows already encoded as JSON, parsing and filtering took JS 4.94 ms, C08 with separate parsing 16.73 ms (3.39×), C09 with separate parsing 17.22 ms (3.49×) and C09 with `prepareJSON` 7.19 ms (1.46×). Private parsed arrays allow in-place scalar conversion and exact key validation without another descriptor walk or copy.

Existing object inputs still need full descriptor checks. Encoding existing objects adds cost and can change their semantics. Direct object filtering took JS 1.17 ms, C08 12.17 ms (10.37×) and C09 12.53 ms (10.67×). C09 won 33 of 72 pairs. A separate six-process check favored C09. There is no consistent improvement on this path.

### Numeric keys and repeated text checks

The synthetic 4,000-label workload compares repeated lowercase checks, parsing and stable sorting with a pipeline that stores a numeric key and sorts once. Each worker prepares the rows once. Each cell has three fresh processes, four warm-ups and twelve timed calls per process. Direct JS uses the same fixed data in memory. Peak RSS is the largest process high-water mark including fixtures.

| Pipeline | C08 ms / JS ratio | C09 ms / JS ratio | Peak MiB C08 / C09 |
|---|---:|---:|---:|
| Repeated | 37.98 / 26.33× | 3.52 / 2.44× | 117 / 66 |
| Indexed | 28.05 / 19.45× | 5.82 / 4.04× | 121 / 68 |

JS took 1.44 ms and peaked at 44 MiB. C09 can directly evaluate bounded conditionals, integer comparisons and integer parsing with literal defaults. The indexed version allocates intermediate records and did not win here. The compiler preserves both sorts in the repeated pipeline. This fixture stayed below 256 MiB in both versions. It cannot certify a memory budget for other data or hosts.

### Worker stage timings

Three separate instrumented cold trials per version at 100,000 rows yielded these median milliseconds. Startup overlaps encoding. Medians do not sum to elapsed time.

| Stage | C08 | C09 |
|---|---:|---:|
| Worker launch through module load | 81.29 | 73.45 |
| Host JSON encoding in chunks | 208.88 | 178.71 |
| Request transfer and queue after readiness | 89.53 | 56.9 |
| Parsing | 217.08 | 100.42 |
| Snapshot validation and preparation | 983.47 | 107.87 |
| Execution including packing | 284.33 | 276.46 |
| Reply transport to handler entry | 108.8 | 3.47 |
| Host handling including reconstruction | 0.17 | 6.96 |
| Shutdown | 11.86 | 6.89 |

C09 prepares two catalogue versions once each. C08 also prepared the original for filtering and ranking separately. Large integer arrays travel in transferred buffers when every value fits signed 64 bits. Wider results retain exact values via structured cloning. Packing shifts some cost into execution.

### Cold and repeated operation

Each operation runs seven queries. Cold timings include import, startup, serialization, validation, responses and shutdown. Warm timings cover queries and responses on prepared data. JS uses trusted direct objects and copies both catalogues at setup. Cold cells use nine fresh processes. Warm cells pool three measured passes in each of three fresh processes after one warm-up. Gaps are the largest intervals between callbacks per operation. Process RSS includes the harness, reference data and results.

| Phase | Rows | Mode | Median ms | Ratio to JS | Gap ms median / worst | Peak RSS MiB median / max |
|---|---:|---|---:|---:|---:|---:|
| Cold | 1,000 | JS | 3.77 | 1.00 | 3.86 / 15.09 | 35 / 35 |
| Cold | 1,000 | C08 | 141.27 | 37.44 | 8.64 / 18.27 | 58 / 59 |
| Cold | 1,000 | C09 | 131.23 | 34.78 | 12.57 / 25.83 | 55 / 56 |
| Cold | 10,000 | JS | 19.88 | 1.00 | 20.08 / 70.79 | 47 / 47 |
| Cold | 10,000 | C08 | 294.14 | 14.79 | 12.13 / 43.00 | 103 / 116 |
| Cold | 10,000 | C09 | 167.17 | 8.41 | 11.38 / 29.81 | 82 / 83 |
| Cold | 100,000 | JS | 292.71 | 1.00 | 293.40 / 489.42 | 164 / 168 |
| Cold | 100,000 | C08 | 2023.62 | 6.91 | 86.40 / 152.16 | 468 / 476 |
| Cold | 100,000 | C09 | 816.17 | 2.79 | 31.47 / 47.71 | 331 / 334 |
| Warm | 1,000 | JS | 2.28 | 1.00 | 2.32 / 7.66 | 37 / 37 |
| Warm | 1,000 | C08 | 5.10 | 2.24 | 1.69 / 3.63 | 58 / 58 |
| Warm | 1,000 | C09 | 2.89 | 1.27 | 1.26 / 2.57 | 55 / 55 |
| Warm | 10,000 | JS | 19.83 | 1.00 | 20.04 / 47.66 | 58 / 59 |
| Warm | 10,000 | C08 | 27.35 | 1.38 | 2.55 / 3.78 | 112 / 113 |
| Warm | 10,000 | C09 | 36.67 | 1.85 | 2.84 / 26.24 | 92 / 92 |
| Warm | 100,000 | JS | 175.46 | 1.00 | 175.66 / 259.93 | 249 / 253 |
| Warm | 100,000 | C08 | 371.40 | 2.12 | 17.59 / 29.71 | 493 / 498 |
| Warm | 100,000 | C09 | 248.22 | 1.41 | 4.98 / 21.47 | 386 / 387 |

At 100,000 rows, cold time fell 60% and median process peak fell 29%. Warm elapsed time fell 33% while the median largest callback gap fell 72%. At 10,000 rows the warm median rose 34% and the worst gap grew to 26 ms. Cold callback gaps also increased at 1,000 rows. These trials cannot establish a latency bound. Keep workers opt-in, reuse them across requests and measure callback tails and peak memory on the target host.

## C10 • Object inputs and constrained hosts

These synthetic measurements compare C09 (8395d85) with C10 on Linux and Node 24.19.0. Use the [local reproduction commands](../../lang/compiler/README.md#ordinary-inputs-reused-workers-and-a-local-memory-budget). All timed results matched independent expectations. Batch generation and worker execution remain opt-in.

### Filtering ordinary records

Across six fresh processes and 144 measured calls per implementation, filtering 12,000 records took JS 1.51 ms, C09 14.79 ms (9.80× JS) and C10 9.78 ms (6.48× JS). C10 improved in every process. Separate allocation sampling estimated 13.35 MB per call before and 9.84 MB after. The remaining work includes checking every descriptor and converting safe integers to BigInt.

On Node, the compiler runtime counts own string and symbol keys separately for ordinary flat records. Proxies and platforms without Node’s proxy detector retain the original single key enumeration. Both paths check prototypes, exact shape, own data descriptors and scalar types before using an independent snapshot.

### Local 256 MiB trial

The archive fixture generates 8,192 records with roughly 8 KiB of text each. It lowercases and searches the body twice, checks the title and returns matching integer IDs in input order. Each mode runs in nine fresh processes across three repetitions. Elapsed time includes fixture generation, JSON serialization, parsing, execution and any worker setup and shutdown. Process RSS includes the worker and test infrastructure. Only the candidate’s partitioned maximum gates this opt-in trial.

| Mode | Median ms | Ratio to same-shape JS | Peak RSS MiB median / max |
|---|---:|---:|---:|
| JS whole list | 506.10 | 1.00 | 346 / 350 |
| C09 whole list | 540.45 | 1.07 | 439 / 439 |
| C10 whole list | 600.69 | 1.19 | 439 / 439 |
| JS partitions | 315.88 | 1.00 | 113 / 115 |
| C09 manual partitions | 526.58 | 1.67 | 160 / 166 |
| C10 worker iterator | 470.22 | 1.49 | 159 / 162 |

All whole-list modes exceeded 256 MiB. Both Cork versions stayed below budget with lazy 128-row partitions. The new iterator automates the existing prepare, run and release sequence. It bounds outstanding partitions, while total memory still depends on page size and result retention. This fixture has a small output. For larger results, consume each page as it arrives.

### Worker reuse and responsiveness

The sustained trial uses two prepared catalogues with 10,000 rows each and seven operations per pass. Each fresh process runs one warm-up and 24 timed passes. A 1 ms heartbeat measures the largest callback gap per pass, including the final turn. Elapsed time excludes setup and teardown. Ratios compare pooled medians. The shorter cold and warm runs below use separate JS baselines and include only three and nine samples respectively, so their nearest-rank p95 equals the maximum.

Three sustained trials gave 18 fresh processes and 432 measured passes per mode. Each worker completed 168 measured calls after warm-up. Gaps are in milliseconds. Peak is the highest process RSS across runs.

| Mode | Median ms | Ratio to JS | Gap p50 / p95 / max | Peak MiB | First six / last six passes, median ms |
|---|---:|---:|---:|---:|---:|
| JS | 12.77 | 1.00 | 12.89 / 29.32 / 73.75 | 70 | 14.46 / 11.40 |
| C09 | 21.11 | 1.65 | 2.14 / 7.30 / 38.93 | 93 | 25.54 / 20.28 |
| C10 | 12.40 | 0.97 | 1.92 / 5.83 / 20.90 | 94 | 19.39 / 10.36 |

The catalogue has 43 recurring integer ranks. C10 groups equal keys in encounter order and sorts the distinct keys. It falls back to stable comparison sorting if 256 groups are reached with input remaining. Both paths compute each key once. A separate controlled trial on an experimental build changed only the ranking algorithm and measured 23.48 ms with the old sort and 16.23 ms with grouping. Lowering the transferable-buffer threshold from 4,096 to 1,024 raised p95 in a separate comparison, so the existing threshold stays.

The C09 slowdown did not reproduce consistently across runs. Repeated sorting was an avoidable cost shared with earlier versions. Startup, warm-up and machine load affect the comparison. The small difference from JS in sustained execution is insufficient to claim general parity.

| Phase | Rows | JS ms | C09 ms / JS ratio | C10 ms / JS ratio | C09 gap p50 / p95 / max | C10 gap p50 / p95 / max |
|---|---:|---:|---:|---:|---:|---:|
| Cold | 1,000 | 2.72 | 134.81 / 49.54 | 114.81 / 42.19 | 12.64 / 19.20 / 19.20 | 11.74 / 17.44 / 17.44 |
| Cold | 10,000 | 23.04 | 213.21 / 9.25 | 196.08 / 8.51 | 9.33 / 32.11 / 32.11 | 10.91 / 17.37 / 17.37 |
| Cold | 100,000 | 407.40 | 1169.71 / 2.87 | 825.91 / 2.03 | 44.02 / 186.49 / 186.49 | 29.60 / 33.54 / 33.54 |
| Warm | 1,000 | 1.72 | 4.17 / 2.42 | 3.44 / 1.99 | 1.38 / 2.48 / 2.48 | 1.22 / 4.75 / 4.75 |
| Warm | 10,000 | 15.91 | 25.86 / 1.62 | 15.38 / 0.97 | 2.40 / 4.59 / 4.59 | 2.25 / 11.65 / 11.65 |
| Warm | 100,000 | 183.76 | 350.80 / 1.91 | 235.91 / 1.28 | 25.31 / 66.15 / 66.15 | 5.49 / 26.90 / 26.90 |

Cold includes module import, startup, data preparation, delivery and shutdown. Short warm trials use three measured passes per process. Their worst gaps increased at 1,000 and 10,000 rows despite lower medians. These are observations on one machine, with no tail-latency guarantee. Keep workers opt-in and measure each host’s real page and result sizes before adoption.

## Review council proposal for an opt-in evaluation

**Decision requested.** Authorize a limited evaluation of the experimental batch path on a pinned compiler revision after the checks below pass. Keep ordinary generation and all existing pins unchanged. This draft grants no release, publication, deployment or application migration authority.

The first evaluation should cover pure collection transformations on synthetic data. Select the execution path for each operation using the [generated guide](../../docs/javascript.md#ask-the-generated-function-which-mode-fits). A reviewer should record the reason, expected behavioural result, latency and memory budgets, baseline revision and rollback owner before testing. Keep data local. A successful evaluation applies only to the workload and host tested.

### Proposed acceptance criteria

1. **Compatibility.** Both frozen surfaces must have zero differences across 451 mainline and 455 pilot contracts. Rebuild ordinary reference and benchmark modules with and without source maps. Require byte equality with the baseline and an ordinary build without batch exports or worker files.
2. **Behaviour.** Require the full test suite, strict TypeScript consumers, existing performance gates and every independent oracle to pass. Include tied, negative, unsafe and arbitrarily wide integer keys. Check rejection of getters, malformed records and invalid JSON, snapshot isolation, concurrent requests, cancellation, release and shutdown. A faster wrong result fails.
3. **Selection.** Execute generated examples for all four paths. Reject unsupported worker inputs and unconfirmed partition independence. Check that ordinary callers need no new dependency. Restrict partitioning to independently verified operations. Never replay external effects to obtain benchmark results.
4. **Reliability.** Run the pinned matrix on one host. Compare cold calls, short bursts and sustained reuse independently. Report elapsed time, p50, p95 and worst callback gaps, memory and dispersion across processes. Require the selected mode to meet the predeclared host budgets. For a sustained p95 slowdown above 10% against the baseline, require an independent repeat and council review before adopting that mode. Investigate individual deadline misses regardless of percentile.
5. **Memory.** Require every candidate partitioned archive trial to stay at or below 256 MiB process peak RSS and return the exact complete result. Exclude whole-list execution on that budget unless it separately passes. Measure the actual page size, input width, concurrency and result retention planned for each evaluation.
6. **Recovery.** Demonstrate the rollback below on an isolated copy. Attach the revision, commands, synthetic results and any exclusions to the decision. A failed gate holds the affected path. Changing a threshold requires a separate decision.

### Rollback drill

1. Before evaluation, retain the pinned compiler identity, lockfile, ordinary output tree and manifest. Run ordinary checks, fresh verification, independent tests and a clean build. Record the generated file list and hashes.
2. Build the candidate in a second clean directory with `cork build --batch`. Repeat with `cork build --batch --check`. Keep modules, runtime, declarations and worker companion together. Exercise one caller at a time behind an explicit host choice.
3. On rollback stop submitting requests, drain or cancel outstanding work, release snapshots and close workers in finally blocks. Discard partial page results. Restore the ordinary caller and its original pin. Rebuild into a clean directory without `--batch` or restore the complete saved output tree. Overlaying files can leave a stale worker behind.
4. Run `cork check`, `cork verify --all --fresh`, `cork build --check`, the strict consumer and independent behaviour tests. Compare output names and bytes with the saved baseline, confirm worker files and batch exports are absent and keep the original lockfile unchanged. Keep the candidate isolated if anything differs.

The compiler tests exercise a clean ordinary → batch → ordinary rebuild, run generated guidance examples and compare mixed-width ranks across modes. Application-specific rollback still requires its own separate drill.

## C11 • Controlled synthetic evaluation

The [reproduction procedure](../../lang/compiler/README.md#reproduce-the-c11-review-on-linux) pins the adoption matrix to logical CPUs 2 and 3 and the complementary trials to 0 and 1 on this Linux host. The CPU allowance was four cores, with no exclusive reservation. Processes were fresh, trials within a lane ran sequentially, and the two lanes could overlap. All figures use Node 24.19.0, synthetic inputs and independent output checks. C10 is 1a8365d. Timing ratios above one mean slower than the comparison implementation.

### Prepared ranking by number of distinct keys

Milliseconds are pooled medians over 18 measured operations per implementation after preparing each input. JS receives trusted rows. Three processes per cell balance all six call orders.

| Rows | Distinct ranks | JS | C10 | C11 | C11 / JS |
|---:|---:|---:|---:|---:|---:|
| 10,000 | 43 | 1.76 | 1.23 | 0.91 | 0.52 |
| 10,000 | 256 | 2.29 | 3.89 | 3.87 | 1.69 |
| 10,000 | 10,000 | 2.09 | 4.93 | 3.65 | 1.75 |
| 100,000 | 43 | 30.28 | 16.25 | 16.46 | 0.54 |
| 100,000 | 256 | 28.97 | 46.91 | 44.38 | 1.53 |
| 100,000 | 100,000 | 50.54 | 91.40 | 57.71 | 1.14 |

Repeated ranks benefit from grouping. At 256 groups with input remaining, the fallback comparison sort pays for repeated key comparisons. C11 fills a preallocated array, converts only exactly representable safe integers for comparisons and retains BigInt for all other ranks. It reuses the temporary array for results. At 100,000 distinct ranks the elapsed time fell 36.9%. At 43 ranks the algorithm was unchanged. Mixed ranks around both safe-integer limits and above 100 bits require exact stable order.

### Application-shaped and conversion checks

Three processes per cell, with 12 timed calls each, produced these pooled median milliseconds. The dispatch baseline uses manual serial dispatch with generated validation. The adapter size check still measured 25 handwritten lines versus five with generated helpers.

| Workload | C10 | C11 |
|---|---:|---:|
| Transformation | 70.46 | 70.18 |
| Ranked search | 10.94 | 10.81 |
| Retry and idempotency | 10.90 | 10.56 |
| Trace pipeline | 71.58 | 70.27 |
| Leaf arithmetic | 7.26 | 8.23 |
| Nested records | 75.88 | 71.98 |
| Round trip | 30.45 | 30.47 |
| Async dispatch | 13.15 | 11.94 |

A separate ordinary-object filter comparison measured JS 1.60 ms, C10 11.34 ms and C11 10.95 ms. Scalar conversion remains expensive. The arithmetic result also needs a repeat before drawing a trend from these small samples.

### Short worker tails

Each short cell rotates 21 fresh processes per implementation. Each cold trial measures one complete seven-query operation, including setup and shutdown. Short warm trials measure three passes per process on already prepared data. Callback figures are the median, nearest-rank p95 and maximum of each operation’s largest 1 ms heartbeat gap in milliseconds.

| Phase | Rows | JS ms | C10 ms | C11 ms | C10 p50 / p95 / max | C11 p50 / p95 / max |
|---|---:|---:|---:|---:|---:|---:|
| Cold | 1,000 | 3.69 | 107.35 | 89.20 | 6.78 / 38.97 / 108.30 | 7.77 / 21.50 / 39.51 |
| Cold | 10,000 | 25.71 | 202.78 | 204.57 | 9.10 / 27.39 / 28.17 | 11.68 / 24.91 / 60.95 |
| Warm | 1,000 | 2.22 | 5.62 | 4.99 | 1.75 / 4.37 / 7.31 | 1.64 / 4.58 / 6.05 |
| Warm | 10,000 | 25.16 | 29.02 | 29.58 | 4.45 / 18.41 / 173.33 | 4.35 / 10.20 / 22.96 |

The earlier short warm maximum increases did not recur in this larger sample. Cold 10,000-row maximum delay increased to 60.95 ms despite a lower p95. A single extreme value can dominate a nine-pass trial. The worker code changed diagnostic wording only. The gallery uses 43 ranks, below the new comparison path. These observations cannot attribute tail variation to a compiler change.

A separate 100,000-row control prepared the original catalogue separately for each function and restarted the worker every pass. Its median largest gap fell from 680.95 ms synchronous to 57.37 ms isolated, at a cost of 982.55 ms elapsed versus 680.54 ms and median process peak 512 versus 346 MiB. Prefer snapshot reuse for compatible repeated queries.

### Whole-list memory

Nine uninstrumented processes per cell processed 8,192 records with roughly 8 KiB of text each. Milliseconds cover generation through shutdown. The ratios use the JS implementation with the same page size. Process RSS includes the host, worker and verification harness.

| Mode | Median ms | Ratio to JS | Peak RSS MiB median / max |
|---|---:|---:|---:|
| JS whole list | 485.01 | 1.00 | 348 / 353 |
| C10 whole list | 577.33 | 1.19 | 439 / 439 |
| C11 whole list | 538.48 | 1.11 | 438 / 439 |
| JS partitions | 253.24 | 1.00 | 116 / 117 |
| C10 partitions | 639.09 | 2.52 | 157 / 172 |
| C11 partitions | 511.23 | 2.02 | 157 / 161 |

In three separate profiled C11 runs, the median cumulative process peak was 30 MiB initially, 32 MiB at worker launch, 249 MiB after whole-list serialization, 379 MiB after preparation and 438 MiB on receiving results. C10 showed the same pattern. Host encoding alone nearly used the entire budget. Worker preparation crossed it before a query ran. These checkpoints cannot separate transient copies, retained inputs and garbage collection. Use lazy 128-row pages on this fixture. A complete encoded list split only after construction misses much of the benefit.

### Scale and blocking

Pooled medians of nine calls per cell. The synchronous mixed workload runs seven queries over two catalogue versions. Fresh converts inputs on every query. Batch reuses a prepared snapshot for searches. The delay column measures a single queued callback. It is separate from the worker heartbeat above. Peaks are process maxima across three processes.

| Rows | Mode | C10 ms | C11 ms | C11 / JS | C11 delay ms | C11 peak MiB |
|---:|---|---:|---:|---:|---:|---:|
| 1000 | js | 2.37 | 1.84 | 1.00 | 1.88 | 36 |
| 1000 | default | 90.01 | 168.76 | 91.73 | 168.86 | 93 |
| 1000 | fresh | 13.71 | 11.86 | 6.45 | 12.60 | 42 |
| 1000 | batch | 13.36 | 10.53 | 5.72 | 11.11 | 43 |
| 10000 | js | 30.19 | 24.34 | 1.00 | 25.90 | 69 |
| 10000 | default | 627.88 | 562.17 | 23.10 | 562.25 | 202 |
| 10000 | fresh | 132.06 | 99.88 | 4.10 | 99.95 | 94 |
| 10000 | batch | 78.04 | 86.45 | 3.55 | 90.20 | 87 |
| 100000 | js | 221.60 | 244.64 | 1.00 | 244.78 | 273 |
| 100000 | default | 9534.15 | 8889.75 | 36.34 | 8889.95 | 581 |
| 100000 | fresh | 929.24 | 886.18 | 3.62 | 886.33 | 388 |
| 100000 | batch | 562.14 | 547.42 | 2.24 | 547.51 | 347 |

Even byte-identical ordinary builds varied between runs. At 1,000 rows the median moved from 90 to 169 ms. Separate runs of the seven gallery workloads also moved unchanged JavaScript timings substantially. Use the paired observations below for comparisons between compilers.

### Matched gallery comparison

The first interleaved trial showed a slower median for four fresh calls in five of six processes. We repeated with all other benchmark jobs stopped, reversing the module load order for half the processes. The table gives pooled medians from 12 fresh processes, with four warm-ups and 12 timed calls per implementation in each process. The last column counts processes where the C11 median was lower.

| Workload | JS ms | C10 ms | C11 ms | C10 / JS | C11 / JS | C11 faster |
|---|---:|---:|---:|---:|---:|---:|
| filter | 1.21 | 8.39 | 8.01 | 6.94 | 6.63 | 9/12 |
| sort | 1.69 | 7.63 | 7.46 | 4.51 | 4.42 | 7/12 |
| search | 2.62 | 9.33 | 10.59 | 3.56 | 4.04 | 2/12 |
| repeated | 6.55 | 32.10 | 35.74 | 4.91 | 5.46 | 1/12 |
| prepared | 6.60 | 12.46 | 12.24 | 1.89 | 1.85 | 7/12 |
| normalise | 3.90 | 5.00 | 5.13 | 1.28 | 1.31 | 4/12 |
| highlight | 5.07 | 13.75 | 13.02 | 2.71 | 2.57 | 6/12 |

Search rose 13.5% and four fresh calls rose 11.3%. Prepared searches showed little change. This workload has only 43 distinct ranks, so it never executes the new high-cardinality fallback. Treat fresh search as an open regression signal. Do not extrapolate the distinct-key improvement to ordinary search.

### Sustained worker review

In two six-process repetitions, each worker performed 24 measured passes after warm-up. Across 288 passes per implementation, C10 and C11 elapsed medians were 13.49 and 13.48 ms against JS 14.10 ms. Callback gap p50 / p95 / max was 2.04 / 8.24 / 29.62 ms for C10 and 2.07 / 9.18 / 30.30 ms for C11. The pooled p95 increase of 11.4% crossed the proposed review threshold.

The separate repeat after other measurements stopped gave elapsed medians of JS 11.76 ms, C10 12.91 ms and C11 10.96 ms. C10 callback gaps were 2.05 / 16.02 / 54.28 ms and C11 gaps were 1.89 / 7.90 / 32.97 ms. The slowdown did not repeat. The direction reversal and the individual spikes warrant review before selecting a latency-sensitive host.

### Council recommendation

A six-process control using C10 for both comparison slots produced 12.23 versus 12.43 ms for search and 36.89 versus 40.20 ms for four fresh calls. The harness therefore showed a 9% spread for repeated calls even with identical compiler code. This limits attribution, especially for repeated calls. It does not explain away the single-search signal.

Recommend a gated, synthetic evaluation of prepared data, high-cardinality ranking and independent partitions. Hold general adoption of fresh search and deadline-sensitive workers pending targeted profiling and host-budget review. Exclude whole-list processing from the 256 MiB trial. Keep the existing compiler pin and default generation. This proposal changes no release status.

## C12 • Confirmation and ingestion

**Review council evidence, synthetic only.** Linux, Node 24.19.0, processes pinned to CPUs 2 and 3. Fresh children ran sequentially. Every timed call matched its independent reference. The [reproduction procedure](../../lang/compiler/README.md#confirm-a-fresh-search-signal) records individual samples, import order, same-build controls and separate confirmation blocks. All worker and batch APIs remain optional.

### Fresh search remains inconclusive

Replaying the earlier 144-call comparison in both loading orders gave C10 and C11 medians of 11.89 and 12.46 ms for ranked search (+4.8%) and 40.16 and 41.36 ms for four fresh calls (+3.0%). The original increases of 13.5% and 11.3% did not repeat at that magnitude.

The new controlled comparison ran two blocks. Each used four paired processes and four same-compiler processes. A confirmed slowdown must exceed 5% and the observed control spread in both blocks, with agreement from at least three of four paired processes per block. The numbers below are candidate/baseline ratios. The control column compares two copies of C10 in block one and two copies of C11 in block two.

| Workload | Block one | Control one | Block two | Control two | Finding |
|---|---:|---:|---:|---:|---|
| Search | 1.092 | 1.007 | 0.956 | 0.989 | Inconclusive |
| Four fresh | 1.228 | 0.986 | 0.937 | 0.996 | Inconclusive |
| Four prepared | 0.991 | 0.931 | 0.942 | 1.104 | No sustained slowdown |

Two additional fresh processes per probe isolated specific changes. Times below are pooled median milliseconds, with the C10 reference in the same processes.

| Substitution | Search reference / probe | Four fresh reference / probe |
|---|---:|---:|
| C11 generated module with C10 runtime | 8.17 / 9.15 | 31.84 / 33.24 |
| C11 with C10 ranking function | 8.28 / 8.04 | 27.40 / 28.17 |
| C10 runtime padded to C11 length | 9.53 / 8.42 | 33.35 / 34.42 |
| JIT disabled for both C10 and C11 | 33.05 / 36.57 | 133.16 / 144.33 |

Shifting source offsets moved the two workloads in opposite directions. Disabling the JIT increased absolute time and still left a gap. Restoring the previous ranking function did not consistently reverse the differences. No single substitution establishes a cause. The fixture has 43 ranks and never enters the high-cardinality fallback.

The consistent cost was converting the same rows repeatedly. On C11 a timed snapshot took 5.63 ms, and a query after preparation took 1.72 ms. Four fresh calls took 35.83 ms versus 12.87 ms including one preparation. Inspector sampling estimated C10 / C11 allocations of 39.92 / 39.90 MB for four fresh calls and 12.90 / 13.09 MB with preparation. Sampling is approximate. Prepare once for stable inputs, and replace the snapshot on any update. Automatic caching of mutable host objects would violate the ownership contract.

### Memory and delivery

Nine fresh processes per mode used 8,192 records with roughly 8 KiB of text each. Each page contains 128 records. The same selection returned the same complete ordered ID list in every mode. Elapsed time includes generation, serialization, validation, execution, delivery and shutdown.

| Mode | Median ms | Peak RSS MiB median / max |
|---|---:|---:|
| JS whole list | 475.82 | 346 / 352 |
| C11 whole list | 552.79 | 438 / 439 |
| C12 whole list | 602.52 | 439 / 439 |
| C12 streamed input, one global query | 614.51 | 283 / 285 |
| JS independent pages | 274.94 | 114 / 116 |
| C11 manual pages | 552.13 | 158 / 162 |
| C11 worker iterator | 561.76 | 160 / 171 |
| C12 worker iterator | 462.94 | 161 / 167 |

C12 whole-list elapsed time increased 9% in this trial. Streaming pages into one global snapshot cut peak memory by 35% but still exceeded 256 MiB. Separate checkpoints showed a median cumulative high-water mark of 249 MiB at whole-list encoding and 379 MiB after preparation. With streamed input, preparation peaked at 198 MiB and the result stage reached 283 MiB. Streaming avoids one giant serialized input but retains the validated records.

Independent pages now require one request and response per page instead of separate prepare, run and release exchanges. The iterator reduced median time by 17.6% against the previous iterator. All nine candidate runs passed the 256 MiB check. Keep whole-list and global-snapshot paths excluded on this budget. Only independently composable operations qualify for this partitioned result.

### C12 against C11

The same controlled harness measured the following pooled medians across both comparison blocks. The classification is based on process agreement within each block, so it can differ from a simple pooled comparison.

| Operation | JS ms | C11 ms | C12 ms | C12 / JS | Classification |
|---|---:|---:|---:|---:|---|
| Filter | 1.37 | 8.20 | 8.43 | 6.15 | No sustained slowdown |
| Search | 2.62 | 9.02 | 9.04 | 3.45 | No sustained slowdown |
| Four fresh | 6.40 | 30.55 | 32.32 | 5.05 | Inconclusive |
| Four prepared | 6.73 | 12.08 | 12.66 | 1.88 | No sustained slowdown |

Four fresh calls were 5.8% slower in the pooled comparison, while the two same-compiler controls showed differences of 10.9% and 11.3%. Retain this as an open measurement question. A separate experiment counting array names and symbols separately won only four of twelve processes. The ordinary array validation path is unchanged.

In the first 10,000-row sustained worker trial, elapsed time fell from 11.10 to 10.63 ms, but p95 of the largest heartbeat gap rose from 5.83 to 7.03 ms. This crossed the proposed 10% review threshold.

The independent repeat also exceeded the threshold. C11 / C12 p95 was 7.17 / 8.40 ms, with elapsed medians of 10.89 / 11.33 ms. The same-worker control using C11 twice gave p95 of 7.24 / 6.23 ms. Each trial uses six fresh processes per mode and 24 measured passes per process. Report the two increases for review despite the substantial variation in the control. This workload exercises prepared queries, separate from the new ingestion operations.

**Recommendation.** Continue synthetic evaluation of prepared data and independent partitions. Hold deadline-sensitive worker adoption pending latency attribution. Keep fresh search under observation. Neither the global snapshot nor whole-list processing qualifies for the 256 MiB budget. No preview approval is implied.

## C13 council evidence — synthetic evaluation only

See the [compiler reproduction instructions](../../lang/compiler/README.md#sustained-callback-attribution-and-global-memory-budget). All measurements use Node 24 on one Linux host. Keep the existing gates and review increases above 10%. These observations do not authorise a release.

### Global and partitioned memory

Nine fresh processes per path, three rotated blocks, unchanged 8,192 records with long bodies, exact ordered IDs checked every time. Times are pooled medians in milliseconds. RSS is the maximum across the nine processes including worker memory.

| Path | C12 ms | C13 ms | C12 MiB | C13 MiB |
| --- | ---: | ---: | ---: | ---: |
| One giant JSON list | 876.2 | 561.6 | 439.1 | 379.9 |
| Paged input, one global query | 716.3 | 620.6 | 293.2 | 222.7 |
| Independent chunks | 472.9 | 498.4 | 162.3 | 164.2 |

Direct JS took 551.9 ms for the full input and 279.7 ms for partitions. The paged global query was 1.12× full-input JS, and independent chunks were 1.78× partitioned JS. The JS baselines run on the calling thread. Partition time increased 5.4%. Host load varied, so treat elapsed changes as observations only.

Separate checkpoint runs found a 197.6 to 286.2 MiB rise from preparation to execution on C12. C13 went from 194.9 to 195.2 MiB. The same validated rows remain live through the single global invocation. For fixed lowercase ASCII words the filter can now short-circuit positive matches without creating long lowercase strings. On misses requiring Unicode casing it still lowers the entire string. The small ordered ID result fits alongside the snapshot. One giant input already reached 379.2 MiB at preparation. Prefer lazy pages for this global fixture. Keep testing Unicode-heavy data, larger results and global sorts before extending that recommendation.

### Fresh and repeated queries

Two independent confirmation blocks on CPUs 2 and 3. Pooled milliseconds across the eight candidate processes, with eight additional same-compiler controls and balanced import and timing orders.

| Operation | JS | C12 | C13 | C13 / JS | Control-adjusted assessment |
| --- | ---: | ---: | ---: | ---: | --- |
| Ordinary filter | 1.95 | 12.55 | 12.42 | 6.38 | No sustained slowdown |
| Fresh ranked search | 3.10 | 12.40 | 12.56 | 4.05 | Inconclusive |
| Four fresh | 8.62 | 43.57 | 45.85 | 5.32 | Inconclusive |
| Four prepared | 8.63 | 16.54 | 16.36 | 1.90 | Inconclusive |

Fresh search ratios reversed between blocks (1.086 and 0.840). Four fresh calls were 5.2% slower overall. The second block's 9.1% increase was within the same-compiler spread of 10.0%. The prepared ratio reached 1.069 in only one block. The ordinary object validation boundary remains unchanged. This workload uses dynamic queries and does not invoke the new literal shortcut.

### Sustained worker latency

The C11/C12 p95 increase did not recur consistently. On CPUs 2 and 3, paired blocks gave 6.04/5.43 and 6.34/6.38 ms. Identical C12 copies measured 5.49 and 5.80 ms. Replacing the worker alone produced 7.11 and 5.54 ms, and replacing only the runtime produced 5.99 and 5.24 ms. Neither change isolated a repeatable cause.

C12 and C13 use byte-identical Gallery and worker modules. The runtime grew by 516 bytes. The table pools two final blocks on CPUs 2 and 3, each with six fresh processes per arm and 24 measured seven-query passes per process on 10,000 rows. The strict suite ran separately on CPU 4. Times are milliseconds. Each gap is the largest heartbeat interval within one pass. Peak is the largest process RSS in MiB.

| Arm | Median elapsed | Gap p50 | p95 | p99 | Max | Peak |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Direct JS | 13.23 | 13.37 | 27.67 | 32.96 | 95.81 | 72.62 |
| C12 | 17.59 | 2.37 | 9.78 | 19.18 | 44.17 | 96.59 |
| C13 | 14.64 | 2.20 | 8.43 | 18.63 | 46.33 | 102.68 |
| Identical C13 | 16.39 | 2.45 | 9.62 | 25.41 | 47.22 | 94.12 |
| C12 runtime | 14.08 | 2.16 | 8.38 | 24.09 | 31.72 | 100.36 |
| Shift runtime source | 15.98 | 2.44 | 10.24 | 20.50 | 37.48 | 94.90 |
| Structured clone | 21.77 | 3.22 | 15.12 | 33.65 | 38.34 | 94.18 |

C13 took 1.11× JS elapsed. Block p95 moved from 10.86 to 12.19 ms and from 7.97 to 6.89 ms. Identical C13 controls gave 9.62 and 8.89 ms. The first increase warrants monitoring. On the alternate CPU pair during concurrent benchmarks, C12/C13/control p95 reached 10.59/18.63/8.42 ms. A separate single-CPU run on CPU 2 gave 12.57/7.27/9.26 ms. Scheduling conditions and outliers matter. No stable causal estimate follows from these differences.

Stage probes gave block medians of 0.64–1.48 ms sending, 10.31–13.05 ms executing including packing, 1.15–2.51 ms delivering and 0.26–0.29 ms reconstructing per pass. Asynchronously reported worker GC medians were near 0.27 ms. Host GC overlapped 6 of 16 probe gaps at or above each block's p95. The clone substitution increased elapsed time in both blocks. Retain packed transfer. Layout shifts changed direction between blocks. Neither host reconstruction nor GC explains all outliers.

**Council recommendation.** Keep batch and workers opt-in. Accept the measured global paged fixture for continued evaluation under 256 MiB. Keep hard deadlines, giant single inputs and general memory guarantees out of scope. Repeat on quiet cores with scheduler traces and negative Unicode searches. Preview.4 remains unapproved.

## C14 council evidence — local synthetic trials

Use the [pressure and scheduling procedure](../../lang/compiler/README.md#c14-pressure-and-scheduling-checks). Linux, Node 24.19.0, C13 baseline 0d03c90. All times are milliseconds. No exclusive CPU reservation. The search and Archive trials can overlap on disjoint CPU pairs. Worker attribution blocks ran separately. Keep preview approval pending.

### Additional paged workloads

Each path ingested the complete collection from 128-row pages. Three rotated fresh processes per implementation. Median elapsed time includes generation, parsing, execution and cleanup. The maximum RSS includes worker memory. Each result was checked against independent ordered IDs after sampling.

| Workload | JS | C13 | C14 | C14 / JS | C13 peak MiB | C14 peak MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 8,192 Unicode bodies | 512.2 | 868.6 | 820.1 | 1.60 | 249.1 | 242.9 |
| 8,192 long misses | 381.3 | 636.0 | 665.0 | 1.74 | 196.9 | 200.5 |
| 131,072 returned IDs | 501.1 | 701.0 | 716.2 | 1.43 | 212.2 | 212.7 |
| 65,536 IDs with 257 sort keys | 317.0 | 717.0 | 507.2 | 1.60 | 205.6 | 205.2 |

The Unicode oracle distinguishes dotted and dotless I, the Kelvin sign and ASCII matches. It returned 4,915 IDs. Global ties retained source order across pages. All four samples stayed below 256 MiB. The narrow Unicode margin warrants larger trials. Misses took 4.6% longer and large results 2.2% longer. The sort implementation was unchanged, so do not project its observed timing improvement onto other workloads.

### Ordinary objects and repeated conversion

The profile sampled transient allocations including collected objects across twelve calls, separately from timing. Estimated filter allocations fell from 122.3 to 67.8 MB and four-fresh allocations from 481.8 to 268.7 MB. Descriptor allocations alone fell from 276.3 to 55.2 MB for the latter. An initial dynamic lookup reduced allocations but took 8.31 versus 7.91 ms. The candidate uses field-specific checks on non-proxy flat inputs with a descriptor fallback. Repeated queries can still avoid conversion entirely by retaining an owned snapshot.

| Operation | JS | C13 | C14 | C14 / JS | Assessment |
| --- | ---: | ---: | ---: | ---: | --- |
| Filter | 1.58 | 9.44 | 9.12 | 5.79 | No sustained slowdown |
| Fresh ranked search | 2.96 | 10.10 | 10.45 | 3.53 | Inconclusive |
| Four fresh | 8.22 | 41.80 | 38.71 | 4.71 | No sustained slowdown |
| Four prepared | 8.17 | 14.90 | 14.98 | 1.83 | Inconclusive |

Two interleaved blocks, eight fresh paired processes plus eight same-compiler controls. Ratios use unrounded pooled medians. Four fresh calls improved in both blocks (5.4% and 8.9%). The earlier increase did not recur. Fresh ranked timing moved in opposite directions (+7.8% and −5.8%). Prepared timing moved −2.1% and +8.3%. Keep both under observation.

### Worker tail attribution

Two isolated confirmation blocks, CPUs 2 and 3. Each arm ran six fresh processes per block with balanced launch order and one warm-up per process. Statistics pool 288 passes of seven queries each on 10,000 rows. Gaps are the largest heartbeat interval per pass.

| Arm | Elapsed | Gap p50 | p95 | p99 | Maximum | Peak MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| JS | 11.15 | 11.22 | 23.87 | 36.91 | 56.79 | 69.38 |
| C13 | 10.70 | 1.79 | 6.12 | 11.80 | 51.17 | 109.30 |
| C14 | 11.06 | 1.82 | 5.85 | 10.96 | 19.79 | 108.22 |
| Identical C14 | 12.83 | 1.94 | 6.99 | 17.11 | 29.39 | 95.58 |
| Structured clone | 17.50 | 2.57 | 8.19 | 12.11 | 17.85 | 97.14 |

Elapsed time was 0.99× JS. C13/C14 p95 moved from 6.36 to 5.74 in block one and 5.78 to 6.58 in block two. The latter exceeds the 10% review threshold. Identical C14 copies gave 6.58 and 7.21. Separate baseline-only blocks gave pooled p95 of 6.17, 6.98 and 6.23 for three identical C13 slots. Compare within blocks before comparing against historical peaks.

Linux scheduling probes gave median host runnable wait of 0.073 and 0.105 ms per pass. In the slowest eight passes by heartbeat gap in each block the corresponding medians were 9.80 and 6.93 ms. Two baseline-only probes also showed elevated waits of 9.20 and 10.94 ms. Host GC overlapped six of sixteen candidate probe tails. Median observed worker GC for those tail passes was 0.30 and 0.37 ms. Scheduling delay is associated with large gaps. The counters cover entire passes, so exact attribution remains open. Retain packed transfer and avoid a hard deadline promise.

### Archive confirmation and transfer policy

The original 8,192 records, JSON producer and exact ordered IDs remain unchanged. The large-message experiment reduced peak RSS but an early trial increased median whole-input latency by 26%. The default therefore retains one message. Callers with an existing giant string can request `'paged'` transfers explicitly. Use lazy `preparePages` for the lower peak.

Final trials used 18 fresh processes per arm, nine in each starting direction, CPUs 2 and 3. Other checks ran on separate cores. Compare C13 and C14 median times and maximum RSS. JS used one list for global operations (554.6 ms) and separate pages for independent filtering (274.3 ms).

| Path | C13 ms | C14 ms | C14 / JS | C13 peak MiB | C14 peak MiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| Whole message | 583.1 | 643.4 | 1.16 | 379.9 | 379.9 |
| Whole string, paged transfer | — | 667.4 | 1.20 | — | 326.2 |
| Lazy pages, global query | 497.6 | 564.8 | 1.02 | 206.9 | 205.9 |
| Independent chunks | 466.9 | 487.1 | 1.78 | 170.6 | 168.6 |

Both original 256 MiB gates passed every block. The independent peak exceeded the historical 164.2 MiB by 4.4 MiB. Both whole-string paths remain over budget. The transfer option reduced maximum RSS by 14.1% versus the whole message and cost 3.7% in pooled elapsed time.

Whole-message timing changed from 558.3 to 726.4 ms forward and 710.7 to 601.4 ms reversed. Global lazy ingestion increased from 490.2 to 588.6 ms forward and 505.0 to 531.5 ms reversed. Independent chunks went from 467.9 to 517.8 ms and 465.8 to 476.2 ms. Treat the pooled increases of 10.3%, 13.5% and 4.3% as open signals. The first reversed direction. The latter two increased in both orders, with much smaller effects in reverse. The parsed input path does not use the new host object field checks.

**Council recommendation.** Continue opt-in evaluations with explicit budgets. Prioritise isolated Archive confirmation with same-build controls, Unicode-heavy headroom and per-interval scheduling attribution. Keep whole-string processing outside the 256 MiB recommendation. Hold hard-deadline adoption and preview.4 approval.

**Isolated confirmation.** After all other checks stopped, an additional six fresh runs per slot on CPUs 2 and 3 rotated and reversed C13, C14 and a second C14 build. Run the memory child with each generated Archive directory and `current-stream`, then repeat with `current-parts`, using identical mode names for all slots. Global medians were 489.4, 430.2 and 444.2 ms, reversing the earlier increase. Chunk medians were 315.8, 413.5 and 311.4 ms. The two identical C14 slots differed by more than the candidate increase. No repeatable causal regression was established. The second C14 slot reached 179.6 MiB for chunks. This still passed the budget but exceeded the earlier historical peak.

## C15 council evidence — synthetic evaluation

Linux, Node 24.19.0, C14 baseline 66a734e. Use the [confirmation and scheduling procedure](../../lang/compiler/README.md#confirm-worker-and-archive-signals). Each timing is in milliseconds. Use ratios within a run. CPU affinity does not reserve a physical core. The first confirmation and attribution blocks ran separately on CPUs 2 and 3. Other trials could overlap on disjoint CPU sets. Raw measurements stay local.

### Worker responsiveness

Two attribution blocks, each with six fresh processes per arm and 24 measured seven-query passes per process. Report the largest heartbeat gap of each pass. These are uninstrumented arms.

| Arm | Median elapsed | Gap p50 | p95 | p99 | Maximum | Peak MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| JS | 11.09 | 11.22 | 24.38 | 64.25 | 77.83 | 69.38 |
| C14 | 12.51 | 1.93 | 7.17 | 15.53 | 77.49 | 108.17 |
| C15 | 11.96 | 1.86 | 7.53 | 15.12 | 21.95 | 111.76 |
| Identical C15 | 13.61 | 2.09 | 7.69 | 14.12 | 28.26 | 99.37 |
| Structured clone | 16.74 | 2.44 | 10.43 | 18.02 | 49.94 | 104.99 |

C15 elapsed was 1.08× JS. P95 rose 5.0% relative to C14. The automated comparison separately recorded p95 of 7.54/7.37 and 5.19/6.45 for C14/C15. The second increase warrants review. It did not repeat across both blocks.

The Linux probe reads both boundaries of each interval. Among the eight largest gaps in each block, median runnable wait was 3.97 and 5.81 ms versus zero median over all passes. Wait accounted for more than half of nine of sixteen tail intervals. Host GC overlapped six. These observations can overlap, and reading counters adds overhead. Scheduling accounts for some tail variability. A hard deadline guarantee remains unsupported.

### Memory and result delivery

Three rotated fresh processes per implementation, 128-row pages, one global query, independent exact ordered IDs. RSS is the maximum across runs including the worker. The JS arm runs on the caller thread.

| Workload | JS | C14 | C15 | C15 / JS | C14 peak MiB | C15 peak MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Unicode | 591.7 | 1036.5 | 776.4 | 1.31 | 241.0 | 199.3 |
| Long misses | 313.3 | 603.8 | 445.7 | 1.42 | 196.6 | 190.4 |
| 131,072 IDs | 481.7 | 937.1 | 722.1 | 1.50 | 212.4 | 213.0 |
| Stable ties | 240.1 | 680.2 | 685.5 | 2.86 | 204.1 | 205.7 |

For Unicode, C14 rose from 191.0 MiB after preparation to 240.6 MiB after delivery. C15 stayed at 199.3 MiB. On Unicode 17 the compiler handles both non-ASCII mappings into lowercase ASCII words without materialising a lowercase copy. Other versions keep native Unicode fallback. The large ID result added about 4.5 MiB from preparation to delivery, and the stable sort added about 7.1 MiB. Peak measurements cannot tell how much was freed at release. The sort was 0.8% slower. No sorting or result transport change was made.

The giant string itself brought process RSS to about 249.5 MiB before preparation. Temporary transfers targeting 256 Ki, 1 Mi and 4 Mi UTF-16 code units peaked at 320.9, 322.8 and 333.7 MiB over six balanced processes each. Shrinking transfers saved little given the retained input and global snapshot. Keep the existing default. Prefer a lazy producer under a memory limit.

### Ordinary inputs

The CPU sample identified array descriptor reads and shape checks alongside record conversion. The candidate retains exact key counts and rejects holes and accessors. Eligible non-proxy arrays use an own-index and getter check before reading. Undefined elements and ambiguous hosts keep descriptor handling. The array still gets copied. Estimated transient allocations across twelve profiling passes fell from 68.4 to 55.0 MB for filtering and from 276.2 to 215.8 MB for four fresh calls. Filtering in two separate object trials improved from 8.42 to 7.32 and 8.71 to 6.97 ms.

The permanent query harness used eight candidate processes, eight same-build comparisons, balanced import order, rotated timing and independent reference equality. Both blocks improved in every row. Ratios use unrounded pooled medians.

| Operation | JS | C14 | C15 | C15 / JS |
| --- | ---: | ---: | ---: | ---: |
| Ordinary filter | 1.64 | 10.51 | 8.84 | 5.38 |
| Fresh ranked search | 2.98 | 11.40 | 9.08 | 3.04 |
| Four fresh | 8.04 | 39.78 | 33.83 | 4.21 |
| Four prepared | 9.42 | 19.69 | 14.21 | 1.51 |

Timing includes runtime and JIT effects. Do not attribute the entire change to descriptor savings. The largest remaining ratio is ordinary filtering.

### Archive reference matrix

Eighteen fresh processes per arm with both starting directions. Median elapsed time and maximum RSS. JS took 473.5 ms on the full input and 252.8 ms on independent partitions.

| Input | C14 ms | C15 ms | C15 / JS | C14 peak MiB | C15 peak MiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| Whole message | 638.5 | 533.8 | 1.13 | 379.9 | 379.8 |
| Whole string, paged transfer | — | 605.8 | 1.28 | — | 335.6 |
| Lazy global | 626.8 | 581.1 | 1.23 | 211.7 | 201.7 |
| Independent chunks | 626.7 | 456.3 | 1.80 | 166.6 | 173.2 |

The separate automated screen gave global medians of 369.1/505.3 and 404.5/462.4 for C14/C15. Paired process agreement fell short of confirmation. The reference matrix reversed that increase. Chunk medians improved in both automated blocks, though the matrix showed a higher peak than the baseline. Retain all observations.

The extended confirmation repeated all three workloads and added both whole-input strategies. Global and chunk medians moved from 532.3 to 525.8 and 415.6 to 407.6 ms respectively. The largest observed candidate peaks across the matrix and both screens including candidate copies were 215.7 MiB global and 188.6 MiB partitioned. These exceed the prior reported primary peaks but remain within budget. The giant-string transfer timing reversed direction between blocks. No memory regression met the confirmation rule.

Worker timing warrants further investigation. The extended run overlapped other checks on separate CPUs. Elapsed time rose from 14.48 to 16.94 ms. P95 moved from 7.87 to 13.56 ms in one block and from 9.99 to 7.38 ms in the other. The earlier isolated automated run also saw higher elapsed time (10.34 to 11.62 ms), while the attribution runs showed a decrease. No signal repeated with the required paired agreement in both blocks. The worker transport is unchanged.

**Council recommendation.** Keep batch execution and workers opt-in. The Unicode headroom and ordinary array results justify further synthetic evaluation. Keep hard deadlines and pre-encoded giant strings under a 256 MiB budget outside recommendations. Recheck worker throughput under controlled contention, ordinary shape validation and retained snapshot memory before considering broader adoption. Preview.4 remains unapproved.

## C16 council evidence — individual JSON records and contention

Synthetic inputs, Node 24.19.0 on Linux. Baseline db40fc9. See [the reproduction procedure](../../lang/compiler/README.md#compare-single-record-ingestion-and-worker-contention). The two-CPU, one-CPU and contention comparisons ran sequentially before the other checks. CPU affinity does not reserve the machine. Each arm ran six fresh processes with 24 measured seven-query passes per process. Gap statistics refer to the largest heartbeat interval per pass. All times are milliseconds. Peak is process RSS in MiB.

| CPU condition | Arm | Elapsed | Gap p50 | p95 | p99 | Maximum | Peak |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Two | C15 | 12.83 | 1.99 | 8.03 | 17.81 | 26.78 | 94.44 |
| Two | C16 | 13.98 | 2.15 | 6.79 | 18.22 | 23.26 | 94.44 |
| Two | C16 copy | 14.35 | 2.08 | 8.68 | 12.09 | 12.15 | 95.06 |
| One | C15 | 11.18 | 2.04 | 10.24 | 28.63 | 33.45 | 95.44 |
| One | C16 | 12.79 | 2.24 | 10.86 | 19.78 | 20.70 | 95.02 |
| One | C16 copy | 10.90 | 2.07 | 9.13 | 18.79 | 25.09 | 95.79 |
| Contended | C15 | 21.98 | 5.69 | 15.41 | 24.03 | 31.18 | 95.62 |
| Contended | C16 | 19.77 | 4.96 | 11.64 | 28.55 | 29.30 | 95.83 |
| Contended | C16 copy | 19.17 | 5.12 | 12.71 | 37.80 | 101.97 | 95.61 |

C16 elapsed was 1.17×, 1.11× and 1.06× JS respectively. In separate probes, one-core contention increased median execution including packing from 9.69 to 16.15, transfer from 0.75 to 1.67 and delivery from 1.03 to 3.28. Reconstruction moved from 0.256 to 0.262. Median runnable wait inside the largest gap rose from 0.71 to 3.69. Among the eight tail intervals per arm, host GC overlapped three in each. Probe overhead and worker scheduling are included. Keep packed transfer and avoid a deadline guarantee.

The separate automatic confirmation found elapsed medians of 12.51 and 12.31 and no sustained p95 increase. Worker maximum RSS increased from 95.0 to 110.3 MiB. The paired increases did not consistently exceed the control threshold. Keep this open alongside the slower uncontented trials.

Only a total direct field projection can move into a filter loop. Other maps retain predicate-first evaluation. Profiling twelve passes separately estimated 56.3 to 54.8 MB for filtering and 208.0 to 219.1 MB for four fresh ranked queries. Shape checks and repeated snapshots remain substantial. A bound intermediate list used by sorting is outside this optimisation.

### C16 ingestion

Six fresh processes per arm, three in each starting direction, same 8,192 records. Before timing, the row producer was compared with every decoded page element. Every child checked the exact ordered IDs. These runs and the following stress trials shared the machine with tests on other CPUs.

| Input | C15 ms | C16 ms | C16 / JS | C16 peak MiB |
| --- | ---: | ---: | ---: | ---: |
| Whole JSON message | 564.7 | 657.9 | 0.97 | 380.0 |
| Whole string with split transfers | — | 560.8 | 0.83 | 315.0 |
| Lazy pages, global | 529.9 | 598.3 | 0.88 | 206.7 |
| Individual JSON records, global | — | 503.0 | 0.74 | 214.1 |
| Independent chunks | 505.3 | 538.0 | 2.20 | 164.5 |

The JS reference used the full JSON input for global work (679.5 ms) and independent pages for chunks (244.8 ms). This includes producer cost. The row interface avoids creating the giant input string and still retains the complete collection. Lazy pages used less peak memory in this trial. Whole and lazy inputs took 16.5% and 12.9% longer than the corresponding C15 runs. Separate automated global and chunk comparisons went in the opposite direction. Keep the timings provisional.

All stress oracles passed. Unicode, negative searches, large results and stable ties respectively took 536.4, 544.7, 694.1 and 573.0 ms (0.79×, 2.10×, 1.86× and 1.35× JS). Their maximum RSS was 194.0, 197.1, 212.0 and 203.5 MiB. Unicode elapsed increased from 490.5 ms, and the large-result C15 sample was unusually slow. Avoid attributing these changes solely to the compiler.

### C16 filtering review

The first interleaved comparison moved filtering from 9.40 to 10.33 ms (5.31× JS), fresh search from 10.57 to 11.52 (3.37×), four fresh queries from 39.24 to 38.01 (4.01×), and four prepared from 19.60 to 17.79 (1.67×). Two focused filter trials moved from 10.14 to 9.13 and 10.24 to 10.06. The independent balanced repeat gave 10.81 to 11.02 for filtering and no sustained slowdown for any query. Treat the single-pass projection as an allocation change with uncertain elapsed benefit. Investigate eliminating the sorted intermediate before broader adoption.

**Council recommendation.** Evaluate individual record ingestion when callers already have a record iterator. Keep the existing page interface for native pages. Preserve the release gate and investigate cancellation during stalled upstream reads, sorted output construction and scheduling variance.

## C17 council evidence — stable ranking

Synthetic Node 24.19.0 trials against C16 at 6cc801a. The [ranking procedure](../../lang/compiler/README.md#ranking-across-the-grouping-limit) ran twice on CPUs 2 and 3, with eight fresh processes and 48 measured calls per slot overall. Timed ranking starts after preparation. Every returned ID sequence matched an oracle with explicit source-index tie breaking. These measurements do not include boundary conversion.

| Rows | Distinct ranks | JS ms | C16 ms | C17 ms | C17 / JS |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 10,000 | 43 | 1.68 | 0.98 | 0.98 | 0.58 |
| 10,000 | 256 | 2.10 | 3.67 | 1.24 | 0.59 |
| 10,000 | 257 | 1.54 | 2.19 | 0.70 | 0.46 |
| 10,000 | 1,024 | 1.55 | 2.28 | 1.81 | 1.17 |
| 10,000 | 10,000 | 1.94 | 2.31 | 2.01 | 1.03 |
| 100,000 | 43 | 21.50 | 11.06 | 9.83 | 0.46 |
| 100,000 | 256 | 25.70 | 30.94 | 10.62 | 0.41 |
| 100,000 | 257 | 28.12 | 28.49 | 10.34 | 0.37 |
| 100,000 | 1,024 | 34.09 | 35.71 | 13.61 | 0.40 |
| 100,000 | 100,000 | 48.31 | 45.73 | 37.64 | 0.78 |

The earlier fixed threshold sent moderately repetitive workloads to a full comparison sort. The adaptive limit keeps those ranks grouped. High-cardinality ranking reuses exact keys and sorts indices. An immediate map now consumes its private sorted result in place. At 10,000 rows the 43-key and all-distinct cases varied in direction between trials. Both 100,000-row all-distinct trials improved.

### C17 broader checks

The first two-CPU worker comparison had nearly unchanged elapsed medians (12.58 to 12.56 ms, JS 10.46), but p95 rose from 6.27 to 12.00 ms. The candidate copy measured 7.13 ms. On a shared core under deliberate contention elapsed fell from 19.58 to 15.92 ms (JS 19.70) and p95 from 16.57 to 10.12 ms. Candidate p50/p99/maximum in the contended arm were 4.90/19.21/21.65 ms, peak 95.49 MiB. The automatic screen did not confirm a regression. The two p95 block pairs were 8.03/5.77 and 7.21/7.93 ms.

Fresh search moved from 10.45 to 10.42 ms, four fresh calls from 38.18 to 36.07 and four prepared calls from 13.98 to 14.89 (3.12×, 4.04× and 1.69× JS). The prepared change was within the control spread. The ordinary filter moved from 8.20 to 9.30 ms (5.26× JS). Its two same-compiler differences were 14.2% and 11.0%. The filtering path does not call the changed ranking code. Estimated allocations across twelve sorting passes fell from 54.0 to 51.3 MB.

The Archive trials yielded peak RSS of 217.4 MiB for global pages, 212.3 for record iteration and 162.6 for independent chunks. Whole messages and split transfers remained over budget at 380.2 and 345.3 MiB. Row ingestion took 459.4 ms against 525.7 for pages, 411.4 for independent chunks and 386.0 for whole-input JS. The automated memory controls also passed.

The focused filter repeat instead measured 8.62 to 8.06 ms. Negative search and global ties reversed direction on repeat. All stress oracles passed. Maximum C17 RSS across both sets was 197.2 MiB for Unicode, 200.2 for negative, 213.7 for large results and 206.8 for ties. Unicode took longer in both sets (522.1 to 583.4 and 482.0 to 698.5 ms). After other checks stopped, six rotated and reversed runs per slot with an identical candidate copy gave Unicode medians 433.0, 475.4 and 488.3 ms respectively, with a candidate peak of 206.4 MiB. Keep the timing signal open even though this fixture does not rank.

A second isolated worker comparison moved elapsed from 13.39 to 11.29 ms and p95 from 6.78 to 7.93 (copy 11.78). Candidate p50/p99/maximum were 1.90/14.94/15.42 ms, peak 94.39 MiB. Both isolated trials saw a p95 increase. The copy reached a 144.6 ms maximum. Do not promise hard deadlines.

**Council recommendation.** Retain the opt-in ranking change for evaluation. Keep Unicode timing and scheduling under review. Investigate interrupted record sources and incremental validation before any adoption decision.

## C18 council evidence — cancellation and stream controls

Synthetic Node 24.19.0 trials compared C17 at 1b0ba2e with C18. The [stream procedure](../../lang/compiler/README.md#confirm-record-stream-behaviour) checks delayed reads, late rejection, cleanup and concurrent worker availability. A native abort signal or worker shutdown can interrupt an asynchronous record pull even when the producer never settles it. Cork discards the partial snapshot and requests upstream cleanup. A producer that ignores cancellation can retain its own resources. The host must still stop its upstream I/O.

### Worker conditions

Six fresh processes per arm, 24 measured seven-query passes each. Gaps are per-pass maxima. Same-build copies and the unchanged JS oracle ran in the same balanced comparison. Elapsed and gap values use milliseconds, peak uses MiB. The [contention procedure](../../lang/compiler/README.md#compare-single-record-ingestion-and-worker-contention) ran before the other checks.

| Condition | Arm | Elapsed | Gap p50 | p95 | p99 | Maximum | Peak |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Two CPUs | C17 | 13.81 | 1.97 | 6.66 | 14.20 | 15.74 | 111.76 |
| Two CPUs | C18 | 11.73 | 1.81 | 5.60 | 10.44 | 28.96 | 95.74 |
| Two CPUs | C18 copy | 11.92 | 1.89 | 8.04 | 27.97 | 106.56 | 96.00 |
| One CPU | C17 | 11.06 | 2.36 | 8.33 | 18.53 | 21.46 | 95.48 |
| One CPU | C18 | 9.13 | 1.88 | 7.59 | 17.49 | 18.22 | 95.70 |
| One CPU | C18 copy | 8.75 | 1.71 | 6.55 | 14.16 | 15.17 | 95.86 |
| Contended | C17 | 19.06 | 5.20 | 16.87 | 21.17 | 29.62 | 95.87 |
| Contended | C18 | 18.41 | 4.93 | 12.26 | 25.30 | 43.55 | 96.39 |
| Contended | C18 copy | 17.68 | 5.01 | 14.70 | 28.58 | 31.79 | 96.20 |

C18 elapsed was 1.08×, 0.96× and 1.20× JS respectively. The separate automatic screen measured 13.10 to 11.65 ms overall with lower p95 in both blocks. The sustained fixture does not exercise the new interrupted-read path. Treat these differences as compatibility observations. Contention raised execution including packing from 8.46 to 12.86 ms, reply delivery from 0.82 to 3.36 and median runnable wait during the largest gap from 0.31 to 3.22. Result reconstruction remained near 0.2 ms. Contended p99 and the worst gap increased. Keep hard deadlines out of the adoption guidance.

### C18 memory and query checks

The extended automatic comparison added row streams to both confirmation blocks. Peak RSS across candidate slots including copies was 209.1 MiB for global pages, 165.5 for chunks, 216.5 for synchronous records and 218.3 for asynchronous records. All budgets passed. Row elapsed rose from 504.1 to 565.4 ms synchronous and 439.2 to 461.2 ms asynchronous. Both elapsed signals were inconclusive under the registered rule. Compare them with the separate component trials below.

The original matrix and query tests used separate CPUs from the other local checks. Six fresh Archive processes per mode, forward and reverse, exact ordered IDs. The row input used the same generated record values with a preflight equality assertion. JS used one list for global operations (617.8 ms) and separate pages for independent filtering (259.4 ms).

| Input | C17 ms | C18 ms | C18 / JS | C18 peak MiB |
| --- | ---: | ---: | ---: | ---: |
| Whole message | 763.1 | 559.3 | 0.91 | 380.0 |
| Paged transfer of giant string | — | 674.6 | 1.09 | 322.2 |
| Global pages | 589.4 | 563.4 | 0.91 | 208.3 |
| Independent chunks | 415.6 | 639.7 | 2.47 | 171.8 |
| Individual records | — | 533.9 | 0.86 | 213.0 |

The chunk timing increase needs separate review. Automated comparison blocks were much closer (428.4/441.2 and 460.2/472.7 ms). Neither giant-string arm qualifies for 256 MiB.

| Workload | JS ms | C17 ms | C18 ms | C18 / JS |
| --- | ---: | ---: | ---: | ---: |
| Ordinary filter | 1.74 | 8.42 | 9.75 | 5.61 |
| Ranked search | 2.99 | 9.50 | 9.59 | 3.21 |
| Four fresh | 8.76 | 36.93 | 37.58 | 4.29 |
| Four prepared | 9.36 | 14.87 | 16.01 | 1.71 |
| Unicode | 530.4 | 634.7 | 531.7 | 1.00 |
| Negative search | 377.8 | 640.9 | 614.3 | 1.63 |
| Large result | 320.8 | 761.9 | 1092.5 | 3.41 |
| Stable ties | 474.7 | 1477.2 | 1297.4 | 2.73 |

Ordinary filtering and four prepared calls were inconclusive. The other two query checks showed no sustained slowdown. C18 changes are specific to streamed input and do not alter the ordinary field checks. The four stress cases peaked at 210.4, 197.3, 214.9 and 204.3 MiB respectively. All matched independent oracles.

### C18 isolated checks and recommendation

After the other checks exited, the Archive child ran eight fresh processes per slot in rotated and reversed order. In temporary directories substitute only the C18 worker or only the C18 runtime into the C17 Archive build. Use `current-rows` and `async-rows` as child modes. Maximum RSS in the complete candidate was 217.5 and 219.1 MiB respectively.

| Producer | C17 | C18 worker only | C18 runtime only | C18 |
| --- | ---: | ---: | ---: | ---: |
| Synchronous | 371.9 | 400.7 | 366.2 | 382.4 |
| Asynchronous | 345.8 | 397.9 | 354.9 | 372.2 |

The isolated increases of 2.8% and 7.6% are smaller than the largest block differences. Worker-only timing suggests further work on the cost of cancellable pulls. The synchronous producer does not await the interruptible iterator wrapper. Avoid attributing its entire timing change to that wrapper.

A separate six-process-per-slot check of chunks measured 377.1/376.1/409.5 ms for C17/C18/C18 copy. Large results gave 607.4/513.5/592.6. Neither initial increase persisted. Focused filtering moved from 5.43 to 5.61 ms. Unicode measured 422.3/450.3/550.9 ms across C16/C17/C18 and 509.8/431.1/468.8 across C17/C18/C18 copy on a separate repeat. The direction reversed. Keep the timing question open.

**Council recommendation.** Continue synthetic opt-in evaluation. Use lazy pages when available and individual records when that matches the producer. Keep the 256 MiB restriction on whole strings, upstream cancellation responsibilities and the absence of hard deadline guarantees explicit. Prioritise reducing cancellable pull overhead and measuring producer sizes and delay distributions. Preview.4 remains unapproved.

## C19 council evidence — interruptible producers

**Decision proposed.** Keep evaluation opt-in and synthetic. No release approval. The change removes an async frame around each interruptible pull. A pending read and its eventual rejection remain observed. A signal interrupts Cork's wait, while the upstream producer remains responsible for releasing its resources.

Run `node scripts/benchmarks/producers.mjs <C18 checkout>` on one pinned CPU. Each of six balanced orders runs fresh Node processes for C18, C19 and a second C19 build. Each process warms one worker, reuses it across nine cases and compares every delivered identifier in order to an independent reference. Timings cover preparation from prebuilt lines. The delayed generator adds a one-millisecond timer every 128 rows. A separate instrumented process counts main-thread promise initialisations, active signal listeners and transfer groups. Timings from this probe are excluded.

| Payload padding | Rows | C18 → C19 asynchronous ms | C19 copy ms | Promises before → after | Transfers |
|---|---:|---:|---:|---:|---:|
| 64 | 8,192 | 33.58 → 19.58 | 24.32 | 82,190 → 65,804 | 64 |
| 1,024 | 8,192 | 66.75 → 52.03 | 62.88 | 82,190 → 65,804 | 64 |
| 16,384 | 1,024 | 25.28 → 24.73 | 33.28 | 10,318 → 8,268 | 16 |

Each async source had one listener while active and zero afterwards. The two promises saved per pull include the final done result. Synchronous promise counts were unchanged. The wide payload hit the size threshold first. With delayed 1,024-character input, the three timings were 134.38, 119.20 and 129.77 ms. Timings varied even on the unchanged synchronous path. These runs establish a reduction in promise creation, with uncertain throughput benefits.

The independent Archive confirmation (`confirm.mjs <C18 checkout> --records`) measured synchronous 419.34 → 413.58 ms and asynchronous 431.17 → 467.12 ms. Async block medians moved in opposite directions, 486.61 → 395.97 and 431.17 → 564.99. The largest candidate record-stream peak was 219.66 MiB. The existing worker probe measured isolated p95/p99/max gaps of 7.19/13.74/16.76 ms and contended gaps of 13.45/36.87/68.46 ms. Under contention, scheduler wait exceeded half the gap in seven of eight probe tails. Keep hard deadlines out of scope.

Rollback by rebuilding all generated files together with the prior pinned compiler and restoring the previous host entry point. Repeat independent parity tests and cancellation checks. Never mix generated workers and runtimes from different builds.

C19 preserved 451 mainline and 455 pilot contracts and all 256 ordinary fixture files. For 100,000 rows and 257 ranks, prepared ranking measured 9.31 ms versus 9.26 previously and 22.04 in JS. Fresh filter, ranked search, four fresh and four prepared queries took 5.08×, 3.24×, 4.00× and 1.73× JS in the reliability harness. No timing increase cleared both confirmation blocks. Peak RSS across both memory orders was 200.8 MiB for global pages and 174.6 MiB for independent partitions. Whole messages and split transfers of pre-existing giant strings reached 380.6 and 316.2 MiB. Keep both out of memory-constrained evaluations.

The four stress fixtures stayed within budget. The stable-ties timing moved from 475 to 573 ms, then 807 to 533 ms on a separate six-process repeat. Negative search moved from 421 to 363 ms, then 388 to 706 ms with the candidate copy at 462 ms. Unicode moved from 501 to 446 ms, then 514 to 620 ms with the copy at 517 ms. Large delivery measured 559 to 554 ms, then 605 to 543 ms. Require independent confirmation before attributing these changes to the compiler.

## C20 council evidence — ordinary host records

The synthetic page uses 25,000 three-field records on Node 24.19.0. The earlier batch path copied each validated record to an internal object and walked the object again to create host descriptors. Direct host construction removes the second walk for eligible scalar records. The descriptors remain writable, enumerable and non-configurable. The proxy fixture checks the sequence of own-key and property-descriptor operations. Accessors, extra keys, invalid integers and ill-formed strings remain errors.

[Reproduce the record and producer profiles](../../lang/compiler/README.md#host-record-and-producer-costs). Across twelve bulk conversions, sampled allocations fell from 574.8 to 318.7 MiB and from 567.6 to 318.0 MiB in reverse order. Shape inspection and record traversal remained prominent in CPU samples. Do not equate these cumulative allocation samples with resident memory or extrapolate to another decoder.

In the 100,000-row, 257-rank prepared operation C19/C20/JS medians were 9.34/9.65/26.77 ms. At 10,000 rows and 256 ranks one of the two repeats was 29% slower, the other 4% slower. Worker, chunk and global elapsed comparisons were inconclusive. The contended callback p95 was 17.59 ms with a 9.56 ms identical-build control. Scheduler wait exceeded half the interval in all eight probe tails. Streaming medians were 460.73 → 457.25 ms synchronous and 396.29 → 384.25 ms asynchronous. No worker latency guarantee follows from this change.

The separate CPU-pinned timing repeat measured bulk 73.94 → 46.16 ms (37.6% lower), with the candidate copy at 49.36. The candidate process measured field-only 1.18, trusted JS mapping 2.17 and scalar Cork 133.91 ms. Bulk was still 21.3× the trusted mapper. This synthetic boundary retains more checks than the mapper. These figures cannot reconstruct a historical application decoder. A first run that overlapped the profiling job measured 96.39 → 42.96 ms and is excluded from that estimate.

The ordinary-object filter repeat measured 8.42 → 8.18 ms versus 1.58 in JS. The broader search confirmation had higher candidate medians for all four operations, with inconclusive blocks. Avoid claiming a general speedup. Maximum stress RSS was 212.9 MiB. Whole input reached 380.1 MiB and pre-existing split input reached 320.2 MiB. All 451 and 455 contracts matched and 256 ordinary fixture outputs were unchanged. Limit the evaluation to opt-in copies where the caller already needs validated host records. Rebuild the generated module and runtime together at the earlier pin to roll back.
