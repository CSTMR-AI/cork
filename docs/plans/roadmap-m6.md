# Cork milestones after M5

**Status:** approved on 2 Jan 2027 at 6:37am AEDT, with the split of M7 into M7a and M7b and the move of #36 into M6. Later that day, ownership of existing tables moved out of M7a into M7a2, and M12 was split into M12 and M12a, under the stack rule below, with the same scope and order. M5 has merged and M6 is in progress.
**Baseline:** `develop` at `b3f20b53a0b625cef69526055cceeb0d98a3c73b` (0.2.0-preview.3). This was the revision the plan was written against. M5 module cards (#52) have since merged in PR #54.

Factory-ready means that agents and teams can build and maintain production applications in Cork reliably: store and migrate data, adopt an existing database, accept and validate external input, call external services, run background work, and review the effect of a change. After fixing the checker crashes in #48 and the initialisation cycles in #36, M7a connects Cork-managed tables to PostgreSQL, and M7a2 extends ownership to tables whose schema another tool already manages.

The plan runs from M6 to M14, with M7 split into M7a, M7a2 and M7b, M8 split into M8 and M8a, and M12 split into M12 and M12a. M8 and M8a run in parallel with M6 and the three M7 milestones because they do not depend on the database work. Native query language support and a kysely adapter are held until a real application shows the need. **M14 marks factory-ready**, subject to its acceptance criteria.

| Milestone | Name | Compatibility | Depends on | Size |
|---|---|---|---|---|
| M6 | Checker scale fixes (#48) and constant init cycle (#36) | C for #48; D for separate #36 fix | M5 | M |
| M7a | Asynchronous PostgreSQL adapters (#59) | C | M6 | L |
| M7a2 | Ownership of existing tables (#59) | C | M7a | L |
| M7b | Owner-bound host writes (#59) and transaction defect handling (#23) | C; E for separate #23 fix | M7a2; the #23 fix can start after M6 | M |
| M8 (parallel) | HTTP client (#60) | B | M5; starts alongside M6 | M |
| M8a (parallel) | Web request handlers (#61) | B; C for request cancellation | M5; combined example uses M8 | L |
| M9 | Record-valued tables and text keys | C | M6, M7a, M7a2, M7b | M |
| M10 | Derived JSON decoders and native application services (#62, #66, #67) | C for derivation and native services; B for adapters | M6; integrates with M8a | M |
| M11 | Authentication, React and time-zone adapters (#63, #64, #65) | B | M5; integrated example uses M7a2, M8a | M |
| M12 | Impact queries | B | M5 | L |
| M12a | Searchable policy and type index | B | M5, M12; indexes M6–M11 | M |
| M13 | Typed background jobs | C | M7a, M7a2, M9, M10, M12, M12a | L |
| M14 | Refund proof programme and production acceptance | A, with B for test harnesses | M5–M13 | L |

Sizes count focused PRs: **S** is one PR, **M** is two or three, **L** is three or four stacked PRs. If a stack grows beyond four, split the milestone before continuing.

## Tracking bindings under epic #68

All bindings stay on the existing issues under [epic #68](https://github.com/CSTMR-AI/cork/issues/68). Track each binding on its existing issue, and add any further acceptance criteria there. Do not create duplicate binding or done-when issues for these bindings. Other work also reuses existing issues where possible, such as #35 for candidates it already lists. M6 covers two bugs, so it has a combined done-when issue linked to #48 and #36.

| Issue | Binding | Delivery |
|---|---|---|
| [#59](https://github.com/CSTMR-AI/cork/issues/59) | Asynchronous PostgreSQL and ownership of existing tables, with both `pg` and `postgres` | M7a, M7a2 and M7b; close #59 after M7b |
| [#60](https://github.com/CSTMR-AI/cork/issues/60) | HTTP client over built-in `fetch` | M8, parallel |
| [#61](https://github.com/CSTMR-AI/cork/issues/61) | Web request handler on standard `Request` and `Response` | M8a, parallel |
| [#62](https://github.com/CSTMR-AI/cork/issues/62) | Structured logging with `pino` | M10 |
| [#63](https://github.com/CSTMR-AI/cork/issues/63) | Sign-in token verification with `jose` | M11 |
| [#64](https://github.com/CSTMR-AI/cork/issues/64) | React | M11 |
| [#65](https://github.com/CSTMR-AI/cork/issues/65) | Time zones and locale formatting with `date-fns` and `@date-fns/tz` | M11 |
| [#66](https://github.com/CSTMR-AI/cork/issues/66) | Typed configuration library | M10 |
| [#67](https://github.com/CSTMR-AI/cork/issues/67) | Random and ID service | M10 |
| Held in #68 | `kysely`, together with native queries | Held; see below |

The Cork team writes the first bindings and the community can add to them, as #68 states. After #59, #60 and #61, evidence from real applications can move an individual binding earlier or later. The documentation list of packages that work well with Cork follows #68: distinguish official bindings, community bindings and recommended packages that need no binding, and add a package once a real application has run on it.

## Rules for every milestone

- A milestone is done when its conformance cases are active and passing, `conformance` CI is green, and both required reviews pass on the exact head. Run `npm run test:conformance`, `node conformance/run.mjs --strict`, `npm run test:compat`, `npm run test:spreads`, `npm test` and `npm run test:all`. Add new integration jobs to the required `conformance` check so a skipped or unreachable database fails the check rather than passing it.
- Case names below are proposed names.
- Before coding a binding, complete the preparation listed on its issue: Given/When/Then behaviour, including failures, and a design covering the module, public API, data rules, security, observability and rollback.
- Compatibility follows [the Stability Charter](../stability.md): A is guidance or diagnostics, B is an additive library, test or tool, C is a compatible compiler or runtime change, D makes previously accepted programs invalid, and E changes the meaning of previously accepted programs. New features are additive and opt-in. Record each mixed change separately. D or E stops the affected work until Daniel approves a compatibility decision with migration and rollback notes ([decisions](../../lang/DECISIONS.md) §50, §60, §61 and §64).
- New syntax is contextual, as table declarations already are. New library modules are imported explicitly, so existing local names keep their meaning. Export capability bounds from M4 cover every new service.
- Update [`lang/SPEC.md`](../../lang/SPEC.md), `lang/DECISIONS.md`, module cards and [`docs/roadmap.md`](../roadmap.md) when each feature lands. Every new public operation gets an executable example.

## Rules for adapters

Every adapter below is generic, self-contained and independent of any one application. It is a typed service with a narrow documented contract, its own tests and a deterministic test fake, following #59–#68.

- The real adapter and its fake run the same service contract tests. Tests using fakes run offline.
- The host performs I/O. Only plain data crosses the boundary, and it is copied (SPEC §9.2). Expected host failures and malformed responses are distinct typed failures.
- Cancellable operations forward the abort signal and stop on cancellation.
- CI pins and tests stated package versions. Third-party packages remain separate dependencies that the application installs.
- A database capability is granted only to the module that owns the relevant tables.

## M6 · Checker scale fixes and constant initialisation cycles

**Goal:** Fix the three crashes and the exponential proof growth in #48 before adding features that traverse nested and shared types. In a separate PR, fix #36 so that the checker rejects constant initialisation cycles through interface implementations and providers, as SPEC §3.1 requires.

**Done when:**

1. `m6-scale-law`, `m6-scale-roundtrip` and `m6-scale-shared-proof` run the three #48 reproducers: law checking on 4,000 nested records, `cork roundtrip` on 2,200 records, and derivation on 22 shared branching records under `--max-old-space-size=96`. Each finishes within 60 seconds. None ends with a native stack overflow or memory exhaustion.
2. Law checking succeeds or returns a normal source diagnostic. Any checker limit produces a normal source diagnostic without rejecting programs that previously checked successfully. Roundtrip completes and preserves the program.
3. Shared subgoals reuse evidence. CI records stored proof-node counts `N(d)` for the shared structure at depths 11, 14, 22 and 44. The depth-22 check succeeds under the 96 MB heap limit. Each doubling at most triples the count: `N(22) ≤ 3 × N(11)` and `N(44) ≤ 3 × N(22)`. The depth-44 check runs under the default heap limit.
4. Differential tests on the existing corpus show the same accepted programs for #48. The existing deep-chain and wide-type stress tests still pass.
5. **#36, separate PR:** reject constant initialisation cycles through interface implementations and providers at `check` and `build`, by following every reference an initialiser can reach. Active regression conformance cases cover both reproducers in #36 and a cycle across modules; each reports a constant initialisation cycle diagnostic naming the cycle. Acyclic programs using interfaces and providers continue to check and run.
6. The #36 PR includes a class D compatibility decision approved by Daniel, with migration, verification and rollback notes, before it merges. The #48 PR can merge independently. M6 is complete only when both fixes have merged.
7. Previously accepted programs still check and keep their behaviour, except the constant initialisation cycles covered by the approved #36 decision.

**Compatibility:** C for #48. **D** for the separate #36 fix, because it rejects programs that currently pass `check` and `build`, even though SPEC §3.1 already requires their rejection.
**Dependencies:** M5. Start after M5 merges.
**Size:** M, in two or three PRs: one or two for #48, and one for #36.

## M7a · Asynchronous PostgreSQL adapters

**Goal:** Deliver the first part of #59 by adding an asynchronous database adapter contract with implementations for both **pg** and **postgres**. Use a separate asynchronous contract so the existing synchronous adapters, described in decision §58, continue to work.

**Done when:**

1. One shared conformance suite runs against the synchronous in-memory store, an asynchronous fake, and real PostgreSQL in CI with both `pg` and `postgres`. It covers existing Int, Bool and Text values, Int keys, transactions and migrations. Cases specific to asynchronous adapters run on the fake and both drivers. No test depends on a hosted or shared database.
2. `m7a-async-transactions` shows read-your-writes, atomic commit across several tables of one owner, and full rollback on typed failure, cancellation and defect. A failure handled inside the transaction can still allow a commit. Cancellation while acquiring a connection, during a read or write, and before commit releases every connection, and CI checks that both drivers' pools return to their idle state.
3. Two independent application processes run conflicting transactions. One commits; the other receives a typed conflict and leaves no partial writes. Unique-constraint violations, conflicts and unavailable connections are distinct typed failures on both drivers. Existing synchronous adapters keep their current failure behaviour.
4. If the connection is lost during commit and the outcome is unknown, the adapter reports that distinct outcome and does not retry automatically. Each transaction uses one dedicated connection. All values are sent as query parameters.
5. For Cork-managed tables, when two processes apply the same migration concurrently, each migration version runs once, and an interrupted migration leaves neither partial rows nor a new version. A database version newer than the program remains an error.

**Compatibility:** C. Existing synchronous adapters and table programs are unchanged.
**Dependencies:** M6.
**Size:** L: the asynchronous contract, shared tests and one driver, then the second driver. Review size limits divide these into smaller PRs.
**Out of scope:** existing tables (M7a2), a query language, owner-bound multi-column host writes (M7b), native record tables and text keys (M9), and transactions spanning owners.

## M7a2 · Ownership of existing PostgreSQL tables

**Goal:** A module can claim an existing PostgreSQL table migrated by another tool, such as Drizzle, and the compiler prevents other modules from writing it. This covers ownership only and adds no query language. The syntax is `claims table orders : Int at "public.orders" key "id" value "total"`.

**Done when:**

1. `m7-existing-table` lets a module claim an existing table created by an external migration fixture that models Drizzle. Cork checks the expected columns and types at startup. A missing column, an incompatible type, a nullable value column or active row security stops startup without changing data. An additional column that is nullable or has a default does not stop startup, so an application can move to Cork one module at a time and an older version can keep running. Cork never runs its own migrations on the claimed table and never changes its constraints, triggers or role grants.
2. A write from another Cork module, or through a read-only view, fails to compile. Two modules claiming the same database table fail to compile within one build, and also fail at startup.
3. The shared cases run on the asynchronous fake and on real PostgreSQL with both `pg` and `postgres`.
4. The example moves one module of an existing application onto an externally migrated PostgreSQL table while older host code continues to use the same database, then rolls that module back to the older code. Documentation states that Cork checks ownership in Cork source and that trusted host code with a raw adapter can still write to the wrong table.

**Compatibility:** C. Programs without claims are unchanged.
**Dependencies:** M7a.
**Size:** L, in four PRs: the language declaration; the fake and shared cases; the PostgreSQL check and column access; the example.
**Out of scope:** automatic conversion of existing schemas, and everything else that is out of scope for M7a.

## M7b · Owner-bound host writes and transaction defect handling

**Goal:** Complete #59 by letting the owner of an existing table use its own host operations to read and write multi-column rows with text or UUID keys. In a separate PR, fix #23 so that an inline transaction defect cancels sibling work as soon as the defect is observed and preserves the original error. Filtering, joins, ordering and paging remain in these owner-bound host adapters.

**Done when:**

1. `m7b-owner-host-writes`: the owning module can bind named host operations to its claimed tables, and those operations can read and write multi-column rows with text or UUID keys. An M7a2 claim names one value column under an Int key, so M7b also lets an owner claim a table that only its host operations access, whatever its key type. Cork still does not migrate that table. Host operations use parameterised values.
2. Only the owner receives the binding. A consumer importing the owner can call its exported functions but cannot invoke the host binding directly, and a write from another module fails to compile.
3. A host operation called inside a transaction must be declared for that transaction and use its database connection; any other host operation is rejected inside the transaction. Rows written through host operations commit or roll back with the rest of that transaction.
4. Extend the M7a and M7a2 shared suite with these cases and run them on the asynchronous fake and on real PostgreSQL with both `pg` and `postgres`. Unique violations and write conflicts remain typed failures.
5. The example extends M7a2 by writing and reading a multi-column row of an externally migrated table under a UUID key, without adding a query language.
6. **#23, separate PR:** reproduce the inline transaction defect case. Fix defect handling so that the original defect is preserved and sibling work is cancelled as soon as the defect is observed, even while cleanup waits. Keep the synchronous reproducer unchanged as a regression conformance case: the call reports the original defect and the sibling writes nothing. With an asynchronous adapter a sibling can run, and write, while an operation such as commit is still awaited (SPEC §7.2), before any defect exists to observe. Cases for the asynchronous fake and both PostgreSQL drivers therefore hold the sibling at a deterministic wait until the defect arrives. They require that wait to be cancelled promptly, including while cleanup runs, no later write from the sibling, and the original defect preserved. The fix changes the observable behaviour of existing programs, so record it as class E and obtain Daniel's approval with migration, verification, isolation and rollback notes before merging. The host-write PR can merge independently. M7b is complete only when both parts have merged; if approval is pending, #23 must still close before M14.

**Compatibility:** C for owner-bound host operations. The separate #23 fix is **E**.
**Dependencies:** M7a2. The #23 fix can be written independently after M6, and its acceptance on both PostgreSQL drivers needs M7a.
**Size:** M, in two PRs: owner-bound host operations, and #23.

## M8 · HTTP client (parallel)

**Goal:** Deliver #60 alongside M6, M7a, M7a2 and M7b, so applications can call HTTP services without waiting for the database work. Use Node's built-in `fetch`.

**Done when:**

1. **#60 fetch:** a narrow HTTP service sends method, URL, headers and body text and returns status and body text, leaving numeric decoding to Cork. An integer larger than 2^53 survives as the original text.
2. Tests against a local server cover an HTTP error status, a network failure, a malformed or oversized response, timeout and caller cancellation. HTTP error statuses are returned to Cork as status codes; network failures and bad responses are distinct typed failures. Timeouts and cancellation abort the request.
3. The service accepts only hosts allowed by its configuration, and applies the same rule to redirects.
4. The binding ships with a test fake. The fetch fake runs a complete program with no network and passes the same contract tests as the real adapter. No database is required for any test in this milestone.

**Compatibility:** B.
**Dependencies:** M5 only. Start in its own PR stack at the same time as M6.
**Size:** M, in three PRs.
**Held:** a separate undici adapter.

## M8a · Web request handlers (parallel)

**Goal:** Deliver #61, so applications can receive web requests without waiting for the database work. Build request handling on standard web `Request` and `Response`. Decode request data with the existing JSON facilities; M10 can later replace manual decoders with derived ones.

**Done when:**

1. **#61 request handler:** a handler decodes path, query and body and passes copied data to Cork. Each declared failure maps to a chosen status, and an unmapped failure is either a build error or a documented generic 500. Defects never expose details. A disconnected client cancels the Cork call.
2. The same handler runs under plain Node and one web framework. No database is required for any test in this milestone.
3. The binding ships with a test fake that passes the same contract tests as the real adapters.
4. The example receives a request, calls an external service through the M8 fetch fake, and returns a mapped response.

**Compatibility:** B for the binding. Cancelling a single request needs one new runtime function, which is C; existing programs are unchanged.
**Dependencies:** M5; the example needs M8.
**Size:** L, in four PRs: request cancellation and handler types; the handler; Node and web framework support; the guide and example.
**Held:** an Express adapter. Add Express as a thin layer over #61 if an application needs it.

## M9 · Record-valued tables and text keys

**Goal:** Let a Cork-owned table store a whole transparent record and use either Int or Text keys, in memory and on both PostgreSQL drivers. Nested records, lists, sums and M4 Money values, stored through a transparent projection, should round-trip without loss. Allow an owner of an existing table to map its columns to a Cork record (#35 item 1).

**Done when:**

1. In `m9-record-table` the owner writes records containing nested records, Maybe, lists, sum types, Decimal and Text, and both the owner, through `owns table`, and a published view read them. An Int larger than 2^53 round-trips exactly.
2. `m9-text-keys` covers empty keys, Unicode keys that differ by normalisation, quotes and SQL-like text. Int key `1` and Text key `"1"` are distinct. Using the wrong key type is a type error. A PostgreSQL UUID key can be read and written as validated text.
3. Negative cases reject functions, unconstrained polymorphic data and opaque values as stored data or keys. A module may store a transparent projection and reconstruct its own opaque value through its constructor. Direct writes from a parent, sibling or child still fail with `TABLE_OWNERSHIP`, and writes through a view with `READ_ONLY_VIEW`.
4. `m9-record-migration` commits rows and migration versions together and rolls both back on failure. Corrupt stored rows produce a diagnostic naming the table rather than a missing value. `cork arch diff` and `cork card` report changes to key and value types.
5. An existing table claimed in M7a2 accepts native Cork reads and writes when its owner maps columns to a record and names its primary key. Cork still does not migrate that table.
6. Existing Int, Bool and Text tables keep their default Int keys and work unchanged with existing synchronous adapters. The new encodings are a versioned extension of the adapter contract; an old adapter given a new table fails at startup with a clear diagnostic.
7. Extend the M7a, M7a2 and M7b shared suite with these cases and run it on the in-memory store, the asynchronous fake, and real PostgreSQL with both drivers.
8. The example converts the M3 to-do app's separate title and completion tables into one record table keyed by text, restarts against PostgreSQL and reads back the same data.

**Compatibility:** C. Existing declarations are unchanged.
**Dependencies:** M6, M7a, M7a2 and M7b.
**Size:** M, in two or three PRs.

## M10 · Derived JSON decoders and native application services

**Goal:** Derive decoders for ordinary external JSON from declared types, and add native services for randomness, identifiers and structured logging. Cork already derives codecs for its own tagged JSON representation, while external APIs still need field-by-field decoders built from the `Json` library (decisions §32). The new services make randomness and logging visible in `needs`, repeatable in tests and subject to export bounds.

**Done when:**

1. `m10-derived-json` decodes nested and recursive records, lists, Maybe, sum types and the existing numeric types from external JSON, using one derivation call instead of per-field code. A `Date` field, whose type is opaque, uses a decoder that the `Date` module supplies. A field can be renamed or given an explicit custom decoder, and manual decoders remain available.
2. The derived decoder reads the JSON number `9007199254740993` exactly and reports the full path of missing or mistyped fields. An omitted Maybe field and a null field follow one documented rule. The default follows existing manual examples by ignoring unknown fields, with an opt-in strict mode. Duplicate keys follow the existing JSON parser rules.
3. Deriving a decoder for an opaque type outside its defining module fails. Inside that module, decoding external data into the opaque type must go through its validating constructor. Round-trip laws pass for generated transparent values.
4. `m10-random-ids` adds a `Random` service for bounded integers, UUIDs and short identifiers. Real values come from the host's cryptographic generator. An invalid range is a typed failure. Seeded tests and replay reproduce identical sequences, and separate tasks follow a documented deterministic rule. A function that omits `needs Random`, or whose export bound excludes it, fails to compile.
5. `m10-structured-log` adds a `Log` service with debug, info, warning and error levels and typed fields. Logs include the emitting module. Tests record entries, and a host sink receives them. Opaque values cannot be logged directly, and the sink redacts fields marked as sensitive.
6. Cache tests show that real `Random` and `Log` services are never treated as reusable evidence, while deterministic fakes follow SPEC §11.2.
7. Three tracked bindings ship with fakes:
   - **#67:** the native identifier service uses the host's cryptographic generator, such as Node's `crypto.randomUUID`. A separate nanoid binding is not required.
   - **#62:** **pino** is a sink for structured logs. Its tests confirm that redacted fields do not reach the output.
   - **#66:** a small Cork library decodes an environment snapshot supplied by the host into a typed record. It reads only declared variables and uses a derived decoder. It does not wrap dotenv; the host may use dotenv or another loader before passing the snapshot. Tests supply configuration without touching the process environment. A missing or malformed variable stops startup before serving requests, names the variable and does not print its value.
8. The example is a configured service that creates an order with a generated ID, decodes its input and logs the outcome. Its fakes reproduce the same output on every run. The M8a request handler accepts a derived decoder without breaking its existing manual-decoder API.

**Compatibility:** C for compiler-derived decoders and native services; B for the adapters and library additions. Console output and existing JSON codecs are unchanged.
**Dependencies:** M6 for scalable derivation. This milestone can start before M9 if capacity allows; M8a is needed for the request handler in the example. M9 is only needed if its example stores records.
**Size:** M, in three PRs at most: derived decoders; native services; adapters.

## M11 · Authentication, React and time-zone adapters

**Goal:** Deliver the remaining bindings in epic #68: **jose** (#63), **react** (#64), and **date-fns with @date-fns/tz** (#65). Each is an independent PR stack. Any of them can move earlier if a real application needs it.

**Done when:**

1. **#63 jose:** the host verifies signatures with an explicit algorithm allowlist and checks issuer, audience and expiry. Expired, wrongly signed, unsigned, wrong-issuer and wrong-audience tokens are distinct typed failures. Because SPEC §9.2 does not pass opaque values across the boundary, verified claims enter through one trusted host binding to an authentication module, which constructs the opaque identity. Negative conformance cases show that another Cork module cannot construct that identity or obtain it by decoding JSON or an error payload. The identity fake is available only to tests.
2. **#64 react:** a sample component calls a Cork function and displays loading, success and typed failure, and reads back copied state. Unmounting cancels pending work. Later responses from a cancelled request do not update the component. React owns rendering and event handlers; no callbacks cross into Cork. The browser bundle contains no Node-only adapter.
3. **#65 date-fns and @date-fns/tz:** convert instants to named zones, resolve local times and format dates for a locale. Tests use Australia/Melbourne to cover a skipped local time and a repeated local time, both of which return typed results rather than a silent choice. An unknown zone is a typed failure. Existing UTC `Date` behaviour is unchanged.
4. An integration example starts a server using the M8a request handler with PostgreSQL, verifies a token, stores a record as JSON text in a `Text` table value, so that it does not need M9, and displays it in the React sample. CI runs it once with real local servers and database, and runs every adapter's contract tests with its fake.

**Compatibility:** B.
**Dependencies:** M5 for the individual adapters; M7a2 and M8a for the integrated example only.
**Size:** M, in three PRs at most.

## M12 · Impact queries

**Goal:** Let an agent or reviewer ask what a change affects. Build `cork impact` on resolved compiler references and the identity rules of SPEC §11.1. Existing commands already show callers and architecture differences; this milestone combines them into transitive answers (decisions §18, §22, §30).

**Done when:**

1. `m12-impact` takes a declaration or a change against a Git revision and reports, as text and deterministic JSON, direct and transitive callers, affected table owners and views, service capabilities, laws, tests and contracts. Each affected item includes one path explaining why it is affected. Deleted declarations are reported from the base revision.
2. A fixture contains direct calls, interface dispatch, callbacks, providers, imported views and nested modules. Tests verify that every affected declaration is reported. Uncertain edges, such as foreign calls or unresolved dynamic dispatch, are marked conservative. Comment-only changes report no execution impact.
3. Results separate checked facts, declared checks and commentary, as M5 cards do, and report a verification result only when the check has run. Affected private declarations are named, as done-when 1 and 2 require. Opaque representations are omitted, and the output says what was omitted.
4. The CLI and the read-only MCP server return equivalent impact results, with byte limits and explicit truncation. Neither writes files nor loads foreign code.
5. An example changes a refund limit policy and uses `cork impact` to list the callers and tests to rerun. CI compares that list with a fresh full verification. If #49 is still open after M5, close it here after its two diagnostic cases pass.

**Compatibility:** B.
**Dependencies:** M5. It can proceed in parallel with later milestones.
**Size:** L, in three or four PRs.

## M12a · Searchable policy and type index

**Goal:** Let an agent or reviewer find the rules and types that already exist. Build the index on resolved compiler references, the identity rules of SPEC §11.1 and M5 module cards.

**Done when:**

1. `m12-index` searches the project's public types, services and policies, and the owned tables and published views that M5 cards list, by name, type, module and service. Policies are the owner's exported operations together with the opaque types they construct, their export bounds, contracts and laws; authored documentation can tag additional declarations as policies. The index does not claim that a policy itself is correct.
2. Results separate checked facts, declared checks and commentary, as M5 cards do, and report a verification result only when the check has run. Apart from owned table names, private declarations are omitted, as are opaque representations, and the output says what was omitted. A stale saved index, detected by source revision or content hash, produces a diagnostic or is rebuilt in memory; it never returns stale results as current.
3. The CLI and the read-only MCP server return equivalent search results, with byte limits and explicit truncation. Neither writes files nor loads foreign code.

**Compatibility:** B.
**Dependencies:** M5 and M12. It indexes features added in M6–M11; add job entries to the index in M13.
**Size:** M, in two or three PRs.

## M13 · Typed background jobs

**Goal:** Add durable, typed background jobs for work that outlives a request. Store jobs in PostgreSQL and let a host-owned worker run them in bounded application scopes. This preserves SPEC §7.1, where Cork tasks cannot detach, while allowing work to survive restarts. Delivery is at least once, and each job carries an idempotency key.

**Done when:**

1. `m13-job-types` declares a job with a transparent payload type, handler, version and retry policy. Enqueueing the wrong payload fails to compile. The handler's `needs` and `fails` are visible to callers of the worker registration and obey export bounds. Only the module that owns a job can declare its handler.
2. `m13-job-outbox` lets the owning module enqueue its own job in the same transaction as writes to its tables, including an existing table claimed in M7a2. The transaction declares the job queue as well as its tables. Committing stores both; rolling back stores neither. This does not permit transactions across different owners.
3. Two workers claiming jobs never both hold a valid lease for the same job. A worker that stops or loses its lease can be replaced after expiry, and a stale worker cannot mark the replacement's job complete. CI kills a worker after the external side effect and before acknowledgement, then shows that the retry receives the same idempotency key.
4. Delayed jobs use `Clock`. Retries are bounded, use a declared backoff, and move exhausted jobs, or payloads of a known version that cannot be decoded, to a failed state that can be inspected and requeued by the owner. Cancellation and defects follow SPEC §7. Shutdown stops claiming jobs, waits for active jobs up to a declared bound and then requests their cancellation. Work that ignores cancellation still delays shutdown (SPEC §7.2 and §9.3).
5. A worker refuses or leaves queued any job with an unknown payload version; it never drops such a job silently.
6. A deterministic in-memory fake runs the same contract tests as real PostgreSQL with both `pg` and `postgres`. An application can create the queue schema with Cork migrations or with its external migration tool. `cork card`, `cork impact` and the M12a index include job declarations.
7. The example queues a notification after an order is stored, restarts the worker and completes it. CI runs the PostgreSQL and fake versions.

**Compatibility:** C. Existing applications have no workers unless the host starts one.
**Dependencies:** M7a, M7a2, M9 and M10. M12 and M12a are needed only to add jobs to the impact and search tools.
**Size:** L, in three or four PRs: job declarations and checking; PostgreSQL queue and leases; worker lifecycle and fake; example and tooling.
**Out of scope:** cron-scheduled jobs, event streams and exactly-once external effects.

## M14 · Refund proof programme and production acceptance

**Goal:** Test the preceding milestones together by reproducing a documented Medusa refund bug and comparing a Cork implementation with a carefully written TypeScript implementation. Include a reference application that uses persistent storage, HTTP, authentication, background jobs and logging. Publish the results whichever implementation does better.

**Done when:**

1. The first PR pins the evidence before implementation. Start with Medusa issue [18437](https://github.com/medusajs/medusa/issues/18437): after a refund was interrupted, a later refund recovered the earlier one and recorded it with the later refund's amount. The fix is [PR 18438](https://github.com/medusajs/medusa/pull/18438), merged as `6523cc491712582fed970b47116c0472a5a1d1fc`; its parent is `8ee82063d51a0f8b2ec0fd613c5c66efee9ba699`. Run the reproduction on both revisions: it must show the wrong record before the fix and the correct record after it. Preserve the upstream MIT notice.
2. Write expectations independently of both implementations: successful refund, refusal above the captured amount, repeated request, interruption after the payment provider succeeds, recovery, and concurrent refunds. Include effect on stored rows and calls to the provider.
3. Implement the same slice in Cork and in strict TypeScript. The TypeScript version uses branded types, restricted constructors, narrow interfaces, lint and import rules, and runtime validation. The upstream fix remains the reference. Both implementations pass the corrected behaviour tests.
4. Run a fixed set of mutations against both: substitute another refund's amount, mix currencies, write another module's table, record a failed refund, forge an approval, introduce an import cycle, and change a comparison inside the authorised policy. Record the first detector for each: compiler, lint, architecture or impact report, test, or none. Include cases neither implementation catches.
5. Freeze an editing trial before running it: tasks, models, budgets, sample size and thresholds. Use at least two model families, fresh sessions and matched budgets, with agents given only the published docs and tools. Compare correct completion, retries, boundary violations and escaped defects. The proposed acceptance threshold is at least 8 of 10 independently scored Cork tasks completed correctly, with no accepted Cork change that bypasses table ownership, module visibility or capability bounds. Report TypeScript results alongside; marking Cork factory-ready does not depend on beating TypeScript.
6. Extend the slice into a reference application with the standard web request handler, jose authentication, PostgreSQL, derived decoders, structured logs and a background job for recording or notifying completed refunds. CI installs Cork from a built archive into a clean project, applies migrations, runs the end-to-end tests against real local services, restarts the application and verifies persisted data. A separate test checks shutdown and rollback of the application version against the documented schema.
7. Verify that #36 (M6) and #23 (M7b) are closed and that their regression cases remain active. No open bug that causes data loss, a boundary bypass, a compiler crash on supported code, or a mismatch that prevents the reference application from running remains unresolved.
8. Commit the harness, sanitised results that can be published, and a report stating scope, maintenance cost and limitations. Normal CI runs the reduced upstream fixtures and both implementations offline; the editing trial is run once before acceptance and its records are stored. Field bundles and private session records stay out of version control.

**Compatibility:** A for the study and report; B for test harnesses.
**Dependencies:** M5–M13. The upstream reproduction can start immediately after M5.
**Size:** L, in four PRs: pinned reproduction; two implementations and mutations; reference application; acceptance report.

## Why M14 marks factory-ready

M13 completes the proposed feature set, but features that pass their own tests do not show that they work together. M14 builds one application through the full path from an authenticated request to durable data and background work, checks installation from a clean archive, and measures whether agents can change the application correctly without crossing boundaries. The thresholds are fixed before the trial, and a failed acceptance test sends the underlying defect back to a fix rather than changing the threshold.

This is a technical readiness claim for the application patterns tested. It does not by itself freeze the language into a stable 1.0 release; the Stability Charter separately requires a frozen core, a support window and a deprecation policy before a stable line. Merging to `main` and publishing remain separate decisions for Daniel.

## Held and deferred

**Native queries and kysely.** Hold Cork query language support for filtering, ordering and limiting, and hold the kysely binding noted in #68. Queries remain in host adapters owned by the module that owns the tables. Reconsider this only when a real application shows that owner-bound host queries are insufficient, for example repeated duplication across modules, inconsistent results, or an ownership boundary that the host adapters cannot enforce. Record that evidence in #68 before scheduling either item. Neither is required for M14.

**Other adapter variants.** The fetch service uses built-in `fetch` (#60); a separate undici adapter is not planned. An Express layer over #61, a nanoid adapter over #67 and a dotenv wrapper over #66 are added only if an application needs them.

**Later features.** These are not required for the acceptance test in M14: joins and transactions across owners; event streams and cron-scheduled jobs; pattern guards, loops, string interpolation, type aliases and nested record updates; atomic updates for provider state; and a package manager. Reconcile the spec and compiler differences noted in #35 (recursive `not not` and literal patterns) as a separate small change.

## Coverage of other issues

| Input | Where it goes |
|---|---|
| #48 checker crashes and proof expansion | M6 |
| #23 inline transaction defects | M7b, separate class E PR |
| #36 constant initialisation cycles | M6, separate class D PR |
| #49 capability diagnostic precision | M5; M12 only if still open |
| #35 item 2, asynchronous database adapters | M7a, tracked with #59 |
| #35 item 1, richer tables and text keys | M9; M7b host operations already support existing rows and keys |
| #35 item 3, read queries | Held |
| #35 items 4–6, derived JSON, randomness and IDs, structured logging | M10, with #62, #66 and #67 |
| #35 item 7, shared HTTP service | M8, tracked in #60 |
| #35 item 8, event streams, and syntax suggestions | Deferred |
