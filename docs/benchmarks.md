# Benchmark Cork and TypeScript

How much does a small library cost to build, call and ship? This comparison exports the same two operations from [Cork](../lang/benchmarks/Orders.crk) and [strict TypeScript](../lang/benchmarks/Orders.ts). `positive` sums positive integers. `ordered` returns the integers in ascending order, leaving the input unchanged. Both use exact integers, including in the sort comparator.

## One measured run

Times are medians. Parentheses give the smallest and largest samples in the same run.

| Measurement | Cork | TypeScript |
| --- | --- | --- |
| Fresh CLI build, ms | 79.38 (76.46–85.37) | 238.30 (224.18–249.47) |
| Sum positives, ms per 100 calls | 38.49 (35.91–48.56) | 0.64 (0.60–0.76) |
| Sort, ms per 100 calls | 176.76 (157.55–195.97) | 7.58 (7.27–8.18) |
| Minified ES module, bytes | 42,853 | 143 |
| Same module with gzip, bytes | 14,994 | 130 |

On this machine the Cork CLI finished this small build sooner. Both TypeScript functions ran faster and the TypeScript bundle was smaller. CLI startup matters for one file. Cork ships a runtime and validates and copies data at the JavaScript boundary. The TypeScript functions trust the caller's types and use native array methods. Sorting also compares different implementations, Cork's merge sort and the engine's array sort. This experiment measures the combined costs. It cannot attribute a time difference to any one of them.

- **Machine** — AMD Ryzen 9 7950X3D, 16 cores, 32 logical CPUs available, 125.3 GiB RAM reported. Ubuntu 24.04.5 LTS, Linux 6.8.0-155-generic x64.
- **Tools** — Node.js 24.24.0, Cork 0.1.0-preview.3 from revision `6400877225d63d3948faa716054d46e4fe25d15f`, TypeScript 5.9.3 and esbuild 0.28.1. The benchmark files accompany this guide.
- **Cork compiler digest** — `37932f2015b324176161b20f47e125bde8c5a9b2aa30c8b5b55605b5879ef554`. Use `node lang/cork version --json` to compare checkouts.

## Reproduce the measurement

Use Node.js 24 at the root of a checkout containing this guide. Install the pinned tools with `npm ci --ignore-scripts`. Try the short correctness check first.

~~~sh
node lang/benchmarks/run.mjs --check
~~~

The [driver](../lang/benchmarks/run.mjs) compiles both programs in a temporary directory, bundles them and calls the exported functions. It checks frozen inputs including empty and negative-only lists, duplicates, zero and an integer above the safe JS number range. The JSON reports the checked languages and sizes. The documentation tests use this mode without timing assertions.

For the full run, use `node lang/benchmarks/run.mjs` with no flag. Save the JSON for the environment, byte counts, individual samples and medians. Run on an otherwise idle machine. Repeat the whole command to see variation between processes.

## What the timer includes

1. **Compile.** Six builds per language alternate which runs first. Each starts a new Node process and writes to a new directory. Time covers CLI startup, checking, JavaScript and declaration output, including Cork's runtime files. Cork runs `build` on one file. TypeScript runs `tsc` with `--strict --target ES2022 --module ES2022 --lib ES2022 --declaration`. There is no incremental build, verification or bundling in the timer. Filesystem caches stay warm between builds.
2. **Bundle.** For each final build, esbuild bundles and minifies the JS entry as a Node ES module targeting ES2022. Both operations remain exported. Count the resulting bytes and gzip level 9 bytes separately. Exclude declarations, the test driver and Node itself. The Cork bundle includes the reachable generated runtime. A second feature sharing that runtime can have a different marginal cost.
3. **Run.** Import both bundles once in one Node process. For indices 0 through 999 generate bigints using `(i * 73) % 401 - 200`. Check agreement on the full input. For each operation, run one batch per language per round, alternating which language runs first. Discard two warm-up batches per language, then time ten batches per language. Each batch calls the public function 100 times with the same array. Check the last result after each batch. Input generation, import and assertions fall outside the timer.
4. **Summarize.** Use elapsed milliseconds from `performance.now()`. Average the two central samples after sorting for each median. The table rounds times to two decimal places. Garbage collection, JIT compilation and other load can affect individual samples.

These are two in-memory operations at one input size. They say little about incremental editor feedback, large projects, browser startup, memory peaks or time waiting on services. Compare your own workload with the same validation obligations on both sides. See [performance tuning](performance.md) for profiling and [Cork for TypeScript developers](typescript.md) for the API differences.
