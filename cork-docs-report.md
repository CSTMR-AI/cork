# Cork syntax and idioms report

## Local delivery

- Branch `codex/cork-docs-syntax-idioms` on Node.js v24.24.0
- Base `origin/develop` at `fc34e15d537f11b4d8a73a79128e52bb7735c0d2`
- HEAD `28dc7ce22668c64a63d605864892aa20238d75c9`
- Commit list since the base
  - 28dc7ce Add the Cork syntax reference and idioms guide with executable examples

The work is local. No compiler, footer or historical compatibility files changed. No push, pull request, merge, deployment or publication took place.

## Files changed

- Updated `README.md`
- Updated `docs/README.md`
- Added `docs/idioms.md`
- Updated `docs/language.md`
- Added `docs/syntax.md`
- Added `lang/docs-examples.test.mjs`
- Updated `lang/validate.mjs`
- Updated `site/pages.mjs`

## Syntax reference outline

- Source and layout
  - Names and lines
  - Reserved words
  - Contextual names
- Literals and operators
  - Numbers and division
  - Text, Bool and Unit
  - Operator precedence
- Definitions and calls
  - Constants and equations
  - Local bindings and blocks
  - Parameters and labels
  - Lambdas
  - Pipelines
- Types and data
  - Type annotations and pairs
  - Lists and dictionaries
  - Records
  - Variants and constructors
  - Optional values and results
  - Opaque types
- Control flow and patterns
  - Conditional expressions
  - Matching and coverage
- Errors and recovery
  - Declaring and raising errors
  - Attempt and error unions
- Generics and interfaces
  - Type variables and constraints
  - Interfaces and implementations
- Modules and visibility
  - Headers and nested modules
  - Imports and qualified names
  - Declared dependencies
- Services and state
  - Services, providers and supply
  - Provider state and contracts
  - Block parameters
- Owned tables
  - Tables, views and transactions
  - Migrations
- Time and concurrency
  - Branches and traversal
  - Deadlines and retries
  - Cleanup and acquisition
- Tests and laws
- Foreign functions
- Typed holes

## Idioms guide outline

- How do I declare or change a variable?
- How do I choose between branches?
- How do I return early?
- How do I build a string?
- How do I write a for or while loop?
- How do I map, filter and fold?
- How do I update a dictionary?
- How do I handle null or missing values?
- How do I recover from an error?
- How do I decode external data?
- How do I update a record?
- How do I model an enum with data?
- How do I write a generic function?
- How do I define an interface?
- How do I hide an implementation?
- How do I inject a dependency?
- How do I keep mutable state?
- How do I roll back several writes?
- How do I run async work concurrently?
- How do I test a rule?
- Anti-patterns
  - Using a sentinel for absence
  - Discarding a useful result
  - Hiding distinct states behind a wildcard
- Coming from TypeScript
- Coming from Python

## Example verification

`lang/validate.mjs` includes `lang/docs-examples.test.mjs` in `npm test`. It uses MarkdownIt, the same parser as the site, and runs each complete Cork file in an isolated temporary directory. Unknown fence formats and indented code blocks fail. Inline grammar shapes are notation.

| Cork blocks | Total | Compiled | Run | Output asserted | Expected failure | Fragments | Planned |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Syntax | 36 | 35 | 35 | 12 | 1 | 0 | 0 |
| Idioms | 23 | 23 | 23 | 2 | 0 | 0 | 0 |
| Combined | 59 | 58 | 58 | 14 | 1 | 0 | 0 |

- 57 bare `crk` fences become independent playground lessons. All go through `check --suggest --json`. Thirteen `main` programs run with an exact result comparison against the `# =>` comment. The other 44 use `verify --fresh --cases 20` with executable claims. The site also runs all lessons in its worker.
- One `cork host` file goes through check and build. A local callback returns three for tea. The generated application must return six for two units. No remote service is contacted.
- One `cork fails UNFILLED_HOLE` file must exit check with status 1 and exactly that diagnostic code.
- `cork planned` is counted separately and excluded. No planned or fragment examples are present. The host, failure and planned formats never become lessons.
- Two `ts` and one `python` comparison fences are illustrative and excluded from the Cork counts.
- Negative controls cover a type mismatch, stale output, unexpected diagnostic, failed claim and malformed lesson fence. Reserved words come from `source.mjs`. `keywords.mjs` is the library search thesaurus. The operator test reads the parser's precedence groups and probes actual parse trees for associativity and special forms.
- A separate coverage check found examples of every declaration and expression kind handled by `lang/checker/print.mjs`.

## Results

| Command | Outcome |
| --- | --- |
| `node --test --test-isolation=none lang/docs-examples.test.mjs` | Exit 0. 3 passed, 0 failed. Counts above. |
| `npm test` | Exit 0. 415 passed, 0 failed, 0 skipped. Samples 0–9, stock contracts, wire JSON, six agent guide examples and 40/40 workflows passed. |
| `npm run test:docs` | Exit 0. 8 passed, 0 failed, 0 skipped. Includes page links, anchors, offline assets and every guide lesson. |
| `npm run docs:build` | Exit 0. Built dist/index.html with 75 guide examples and cstmr-ai-cork-0.1.0-preview.3.tgz |
| `npm run test:conformance` | Exit 0. 26 tests passed. 22 cases, 20 passed, 0 failed, 2 pending with matching pins, 1 known gap. |
| `npm run test:compat` | Exit 0. Both negative controls passed. Baseline 5750611 checked 451 contracts with 0 differences and 11 additions. Baseline ce0e59f checked 455 with 0 differences and 7 additions. |
| `node scripts/stability/check.mjs --base origin/develop` | Exit 1. `Error: Expected full base commit` |
| `node scripts/stability/check.mjs --base "$(git rev-parse origin/develop)"` | Exit 1. `Error: Add a compatibility record for docs/idioms.md` |
| `git diff --check origin/develop..HEAD` | Exit 0. No whitespace errors. |
| `npm run test:all` | Exit 0. Compatibility passed, 418 strict tests and 40/40 strict workflows passed, packaged install passed, 5 playground tests and 8 docs tests passed. |

The generated `llms.txt` lists both guides. Search includes 49 entries for syntax and 27 for idioms. The two pages add 34 and 23 playground lessons respectively. The site source viewer rejected an initial link outside its allowed directories. The final guide links to the existing view example instead. Site checks passed after that correction.

## Candidate roadmap items

These are observations about current syntax, without commitments to language changes.

| Task | Friction observed today |
| --- | --- |
| Iterate until a condition holds | A retry-like pure loop such as halving until a number is small requires a recursive helper or a state transition for `unfold`. There are no statement-level `for` or `while` loops. |
| Return early | A successful early exit needs a separate equation or a branch around the remaining work. `fail` adds a typed failure if it escapes. |
| Guard a pattern | `Some(n) when n > 0` is rejected as a match head. Nest `if` under `Some(n)`. `when` belongs to laws. |
| Interpolate a string | `"n = #{n}"` is rejected. Use `"n = " <> show(n)` and choose formatting explicitly. |
| Accumulate mutable state | A shared counter must be passed as a value or enclosed in a stateful provider. A wait between `state.get()` and `state.put(n)` allows interleaving. |
| Name a long type | `type Id = Int` cannot introduce a synonym. A wrapper introduces a distinct type and requires explicit construction and extraction. |
| Update nested data | Updating an address in a profile takes an intermediate binding because the record update base must be a simple name. |
| Divide by a configurable size | `n // size` is rejected even when a caller has validated the size. `div(n, size)` still returns a Maybe. |
| Pass effectful callbacks around | An ordinary callback must be pure. A `do` parameter can run effectful work but cannot be saved for later. |
| Compare decimal or float literals in a match | Direct probes rejected `1d` and `1.0` in patterns. Bind a variable and compare it in the branch. |

## Risks and open questions

- The PR base gate still requires a new assessment. Its policy includes `docs/`, `lang/` and `site/`. The exact failures are above. The existing policy and protected history were left unchanged per the task instructions.
- The parser rejects `main() = not not true` with `2:14: parenthesize not` even though the draft grammar permits recursive negation. The reference uses the accepted `not (not true)`. The grammar's literal pattern production is also broader than the checker for Float and Decimal. These differences need an owner decision about whether to adjust the specification or implementation.
- M4 narrow capabilities and M5 module cards are **planned** and remain pending in conformance. Currency-safe Money is **planned**. Plain Money cannot distinguish currencies. The guides do not rely on these features.
- The operator inventory test reads the parser's precedence object directly. Refactoring its declaration may require updating the test. The browser worker exercises the lessons, but no interactive Chromium layout test ran.
- The host example uses a deterministic local callback. The guide checks use a 20-case sampling budget. This does not certify external adapters or prove sampled laws universally.
- The report filename was unspecified. This report is an uncommitted handoff file at the checkout root so it can include the final commit ID.
