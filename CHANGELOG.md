# Changelog

## 0.2.0-preview.3 (unreleased)

### Breaking changes

Preview 2 and `0.1.0-preview.3` accepted all seven cases. Read [Upgrade Cork](docs/upgrading.md) and keep your pin until you have tested the migration.

- [Move hidden record access into the defining module](docs/migration.md#move-hidden-record-access-into-the-defining-module). A constructor with the same name no longer exposes another type’s fields.
- [Qualify colliding service keys](docs/migration.md#qualify-colliding-service-keys). JavaScript startup rejects a short key shared by two services even when the other key is fully qualified. [Check both keys on each pin](docs/upgrading.md#ambiguous-service-keys).
- [Handle rejected application calls](docs/migration.md#handle-rejected-application-calls). A falsy value thrown by a console callback or database adapter now triggers `CrkDefect`. A rolled-back commit could previously return `Ok`.
- Error payloads containing opaque values now fail to compile, including values nested in records, containers or error unions. [Use transparent data or a safe projection from the owner](docs/migration.md#use-transparent-error-payloads).
- The checker rejects [constant initialization cycles](docs/syntax.md#constants-and-equations) through interface operations, provider methods and provider state. [Break the cycle](docs/upgrading.md#constant-initialization-cycles) before upgrading.
- [Stop an application from its own callback](docs/migration.md#stop-an-application-from-its-own-callback). `app.stop()` now requests cancellation of a call and joins it even when it runs before that call first waits. The call could previously return `Ok` after `stop()` had resolved.
- A defect inside `ensure` now cancels sibling work before the cleanup runs and stays the reported error even if the cleanup or a database rollback throws. [Check calls that rely on sibling writes during cleanup](docs/migration.md#stop-relying-on-sibling-work-after-a-defect).
- A provider for the built-in `Clock` or `Console` now fails to compile. It was accepted and then ignored, so calls reached the host without appearing in `needs`. [Declare your own service](docs/migration.md#replace-a-provider-for-clock-or-console) and [check both pins](docs/upgrading.md#providers-for-built-in-services).

### Other changes

- [Answer web requests](docs/requests.md) with a Cork function through `requestHandler`, which works on standard `Request` and `Response` objects. `nodeListener` connects it to a plain Node server ([#61](https://github.com/CSTMR-AI/cork/issues/61)).
- The [`HttpServer`](lang/stdlib/README.md) library module describes web requests and replies and decodes JSON bodies with a typed failure ([#61](https://github.com/CSTMR-AI/cork/issues/61)).
- Hosts can [cancel one application call](lang/compiler/README.md#application-supplied-callbacks) with an `AbortSignal` through `withSignal`. `app.stop()` still cancels every call ([#61](https://github.com/CSTMR-AI/cork/issues/61)).
- A [React sample](https://github.com/CSTMR-AI/cork/blob/develop/examples/react/README.md) calls Cork from a component, shows loading, success and a typed failure, and cancels pending work on unmount ([#64](https://github.com/CSTMR-AI/cork/issues/64)).
- Supply a database adapter that returns promises through the new [`asyncDatabase`](docs/tables.md#supply-an-asynchronous-adapter) provider. Synchronous adapters work as before. An in-memory [`asyncStore`](lang/adapters/fake.mjs) is included for tests.
- [Keep owned tables in PostgreSQL](docs/tables.md#use-postgresql) with `pgStore` and the `pg` package, or `postgresStore` and the `postgres` package.
- An owned table can [list database failures](docs/tables.md#handle-database-failures) after `fails` and handle write conflicts, unique violations, lost connections and unknown commits as typed errors from the new `DatabaseErrors` module.
- [`Json.read`](lang/stdlib/README.md) decodes ordinary JSON into transparent types with derived decoders, so API payloads need no per-field code.
- The [`HttpClient` and `HttpFetch`](lang/stdlib/README.md) library modules describe HTTP calls with typed failures and pass them to a host callback ([#60](https://github.com/CSTMR-AI/cork/issues/60)).
- [Call HTTP services from Node](docs/http.md) with an adapter over the built-in `fetch`. The host lists the allowed origins, and a test fake answers without a network ([#60](https://github.com/CSTMR-AI/cork/issues/60)).
- Playground lesson titles and new Edit links omit guide section numbers. Existing numbered bookmarks still open the same examples.
- The [`TimeZone` and `TimeZoneHost`](lang/stdlib/README.md) library modules convert instants to named zones, report skipped and repeated local times and format for a locale through a host callback ([#65](https://github.com/CSTMR-AI/cork/issues/65)).
- An optional [time zone adapter](lang/adapters/time-zone.mjs) answers those callbacks with `date-fns` and `@date-fns/tz`, and a fake uses fixed zone rules. A host already written against the `format` callback on develop now answers `Done(Formatted(text))` instead of `Done(text)`, and `Done(NoLocale)` instead of `NoLocale`.
- Syntax errors caused by `let`, `const`, `return`, braces around code or `=>` now name the Cork form to write instead.
- The home page wraps long headlines and shows one availability badge for the developer preview. Planned milestones keep their own badges.
- The [`SignIn`](lang/stdlib/README.md) library module turns a host-verified sign-in token into an opaque identity, with a typed failure for each rejection ([#63](https://github.com/CSTMR-AI/cork/issues/63)). The optional `lang/adapters/sign-in.mjs` adapter verifies tokens with `jose`, which your application installs, and `sign-in-fake.mjs` stands in for it in tests.
- The playground lists lessons in the selected guide’s language. Links from [Primeros pasos](docs/getting-started-es.md) open the example with Spanish instructions.
- `cork check` warns with [`TEXT_INTERPOLATION`](docs/diagnostics.md#text_interpolation) when a Text literal contains `${name}`, which Cork keeps as written. Exit status is unchanged.
- Law checking and `cork roundtrip` handle deep record chains. Recursive law checks limit the memory they use to remember earlier results. Shared recursive derivations reuse proofs, and [oversized check reports](lang/checker/README.md#shared-evidence-in-check-reports) can refer to an earlier proof by ID ([#48](https://github.com/CSTMR-AI/cork/issues/48)).
- Checking a module with [export bounds](docs/services.md#limit-the-services-an-export-can-use) now finishes on recursion whose type arguments keep growing, where it hung or ran out of memory ([#89](https://github.com/CSTMR-AI/cork/issues/89), [#120](https://github.com/CSTMR-AI/cork/issues/120)).
- `cork learn habits` lists [spellings from other languages](docs/idioms.md#habits-to-drop) and the Cork form of each. Agents can request the same topic through MCP.
- The documentation site publishes a Markdown copy of each guide and library page for agents. `llms.txt` links to them with their sizes and `llms-full.txt` holds the language documentation in one file. [Read the documentation as Markdown](docs/tooling.md#read-the-documentation-as-markdown).

- [Module cards](docs/modules.md#read-a-module-card) describe public boundaries, required services, resolved dependencies, declared checks, commentary and omissions. Use `cork card --json` for a project snapshot or name one public module. When an unknown name or field stops a project from checking, `cork card` now suggests a specific repair.

- Bounded exports now distinguish a database read reached through a concrete error-union constraint from an unrelated read in a recursive implementation ([#49](https://github.com/CSTMR-AI/cork/issues/49)).
- [Export bounds](docs/services.md#limit-the-services-an-export-can-use) check the services a function may require. Architecture diffs report changes to those bounds.
- Bounds include provider state initializers and the interface methods selected through generic wrappers, callbacks, derived generators and prelude helpers. Checking a bounded higher-kinded call no longer crashes. A service outside the grant reports `CAPABILITY_EXCEEDED` on the export even when a callee omits it. Running a forwarded `main` checks `Show` on its result just as running it directly does.
- Export diagnostics follow concrete `given` constraints and distinguish nested calls at different types. Recursive generators count dependencies only for fields they can generate.
- Transparent error payloads keep their previous JSON behaviour. Deep or shared error declarations no longer overflow the checker or expand once per path.
- Checking a `Json` constraint containing a non-error union member no longer crashes the compiler.
- [Money](docs/services.md#convert-currencies-explicitly) adds currency-indexed minor units, same-currency arithmetic and explicit conversion with ties to even.
- [Draw random integers, UUIDs and short identifiers](docs/services.md#draw-random-values-and-identifiers) through the built-in `Random` service. Applications use the host's cryptographic generator and checks repeat from their seed ([#67](https://github.com/CSTMR-AI/cork/issues/67)).
- [Write structured logs](docs/services.md#write-structured-logs) through the `Log` service of the standard `Logging` module, with redacted fields and a pino sink ([#62](https://github.com/CSTMR-AI/cork/issues/62)).
- The homepage and [roadmap](docs/roadmap.md) now show M0–M5 as available in the development build. The web build retains Mida analytics and A/B testing on the same pages as main. The portable documentation ZIP excludes Mida.
- Browse the [A–Z index](docs/az.md), follow [Primeros pasos](docs/getting-started-es.md) in Spanish and explore the [design thesis](docs/design.md) and [case studies](docs/case-studies.md).
- The website shows [implementation status](docs/implementation.md) from the architecture suite and runs [standalone samples](lang/SAMPLES.md) in the playground. Building the site now requires Git for the test fixtures. The package includes the conformance runner and its inputs.
- See [governance](docs/governance.md) for questions and contributions and [licence and versions](docs/licence.md) for redistribution and exact source revisions.
- New guides cover [Cork for TypeScript developers](docs/typescript.md), [internationalization](docs/internationalization.md) and [performance tuning](docs/performance.md). The [glossary](docs/glossary.md) explains language terms and the [benchmark](docs/benchmarks.md) compares two small library operations.
- Look up [diagnostic codes](docs/diagnostics.md) with checked reproductions and fixes.
- Run [npm recipes](docs/recipes.md) against generated modules and use the page links to suggest edits or report documentation problems.
- The npm archive includes the [M3 to-do example and TypeScript comparison](docs/examples.md). The documentation site identifies the package version and build commit when available.
- The [compatibility gate](docs/stability.md#review-a-breaking-change) checks impact flags, behavioural probes and decisions that name an assessment or declare one of its listed sections. Ledger links are optional. The gate rejects misplaced decision references, placeholder approvals, duplicate JSON keys and references to missing decisions or assessments.
- Private module diagnostics name the module and its owner for import lists, dotted imports and `uses`.
- `cork arch diff` distinguishes built-in types from same-named user types and recognises equivalent spellings in common cases. See [known exceptions](docs/modules.md#what-to-review-by-hand).
- `cork arch diff` reports changes to exported type parameters, opacity and parent interface constraints, even when the public members stay the same. Changes to [public implementations can go unreported](https://github.com/CSTMR-AI/cork/issues/10).
- A type and a nested module in the same scope must have different names. Rename one and update its references before rebuilding M1 projects.
- Cork reserves `Prelude` for the implicit module. [Rename any preview module called Prelude](docs/migration.md#rename-a-preview-module-called-prelude) before upgrading.
- Provider bindings accept dotted module paths on both sides.
- `cork arch diff` reports visibility changes and changes to an export's kind or signature, including a function replaced by a constant of the same name.
- The checker reports `ambiguous qualifier` when an import and a nested module bind the same qualifier to different modules.
- `cork interop` and `cork explore` respect nested module privacy when listing exports. `cork interop FILE --stub` uses the file’s root module.
- `cork arch diff` reports dependencies introduced by qualified types and services in nested module signatures. It also tracks sibling re-exports and distinguishes local service calls from module references.
- [Owned tables](docs/services.md#give-one-module-permission-to-write) support read-only views, owner migrations, declared transactions and a simulated database adapter.
- An owned table can [list database failures](docs/tables.md#handle-database-failures) after `fails` and handle write conflicts, unique violations, lost connections and unknown commits as typed errors from the new `DatabaseErrors` module.
- The M3 to-do app in `examples/m3-todo` demonstrates nested modules and owned tables in a source checkout. Four active conformance cases check the working app and three rejected edits involving a direct table write, a dependency cycle and a private import.

## 0.1.0-preview.3

- The homepage shows how a callback report led to a regression test. Review [upgrade and rollback steps](docs/migration.md#evaluate-preview-3) before changing a pin.
- Optional [local feedback sessions](docs/feedback.md) for developers and coding agents. Collection is disabled by default. Review exports before sharing.

- [Stability Charter](docs/stability.md) and offline compatibility gate for preview changes.
- Standalone foreign callbacks named like prelude methods now keep their wire names during verification.
- Optional verification summaries, detailed feedback and [ordered effect checks](lang/verify/README.md#test-consequential-effects).

## 0.1.0-preview.2

- Cork now lives in [CSTMR-AI/cork](https://github.com/CSTMR-AI/cork). The local npm archive is `@cstmr-ai/cork`. [Switch from the first preview](docs/migration.md#move-from-the-first-standalone-preview) without changing your `.crk` files.
- [Seven starter prompts](docs/prompts.md) cover coding with an agent. Copy them from the website, `cork learn` or MCP. Run the first answer in the playground.
- GitHub now highlights `.crk` source files using Nim’s grammar as a temporary fallback. The files stay out of Nim’s language statistics.
- All three `cork init` starters include the rule and preserve existing Git settings. [Add highlighting to an existing repository](docs/tooling.md#highlight-cork-on-github).

## 0.1.0-preview.1

First standalone Cork developer preview. This is a preview package for testing and evaluation. It targets Node.js 24 and draft 3 of the language specification.

### Language and tools

- The compiler checks explicit types, services, failures and patterns, then emits ES modules and TypeScript declarations.
- Examples, laws, service contracts, a simulated clock and replay support testing.
- The CLI includes project starters, formatting, build checks, source maps, help, library examples and structured diagnostics.
- Language server, VS Code and read-only MCP support share the compiler’s static analysis.

### New in the standalone distribution

- Cork has its own package, command, artwork, guides and offline documentation site.
- The playground includes a repairable print-preview example and examples from the guides.
- Local package tests exercise both binary names and all three project starters after an offline install.

### Compatibility

The `crk` command, `.crk` extension, `crk.json`, runtime filenames and protocol names remain available. See [the migration guide](docs/migration.md) before switching a pinned application.

Syntax, APIs and generated code may change during the preview. Rebuild the complete output with the same compiler version and run your application’s own tests after upgrades.
