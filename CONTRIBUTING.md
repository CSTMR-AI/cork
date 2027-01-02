# Contributing to Cork

The fastest useful contribution is a report of where you got stuck. Include the line you wrote, what you thought it meant and what Cork told you. A small reproduction beats a screenshot of a whole project.

[Ask a question](https://github.com/CSTMR-AI/cork/issues/new?template=question.yml) or [report a documentation problem](https://github.com/CSTMR-AI/cork/issues/new?template=documentation.yml) in GitHub Issues. See [governance](docs/governance.md) for design decisions and review.

## Branches

Start ordinary work from `develop`, the integration branch. Use a topic branch such as `feature/clearer-errors`. **Open your pull request against `develop`**, including for documentation changes. Check the base branch in the pull request form.

The [branch workflow proposed in PR #16](https://github.com/CSTMR-AI/cork/pull/16) reserves `main` for the released line. Under that proposal, a release branch (`release/*`) starts from `develop`, and an urgent fix (`hotfix/*`) starts from `main`. Maintainers would merge either into `main` and bring the result back into `develop`. A requirement to use these branch prefixes is **not yet decided**.

## Run the compiler

Use Node.js 24. The compiler has no runtime npm dependencies. From the repository root, try a small check before installing contributor tools.

~~~sh
node lang/cork --version
node lang/cork check lang/examples/preview.crk
node lang/cork verify lang/examples/preview.crk --all --fresh
~~~

For a full checkout, install the pinned development dependencies. The following checks run trusted examples and build temporary test projects. No service account is required.

**Not checked by the docs tests.**

~~~sh
npm ci --ignore-scripts
npm run test:all
~~~

| Command | Coverage |
| --- | --- |
| `npm test` | Compiler, project tools, samples, agent guide and end-to-end workflows |
| `npm run test:strict` | The same checks with a strict TypeScript consumer |
| `npm run test:package` | Pack, install offline, reinstall from the lockfile, exercise both CLI names and three starters |
| `npm run test:playground` | Browser compiler and reference cases in worker threads |
| `npm run test:docs` | Build the static site, check links and run the browser-ready examples in workers |
| `npm run test:conformance` | Run architecture regression tests and compare compiler outcomes with their pins |
| `npm run test:postgres` | Run the database contract on the disposable PostgreSQL at `CORK_POSTGRES_URL`. Fails without one |
| `npm run test:all` | Compatibility, strict, package, playground and docs checks |
| `npm run test:browser` | Interaction, keyboard, layout and accessibility checks in local Chromium |
| `npm run test:offline` | All library examples through the offline browser editor |

The [release guide](RELEASING.md) covers portable ZIPs, checksums and preview downloads.

For the browser pass, set `CHROMIUM` to the absolute path of the browser. The tests use Playwright Core and do not install a browser. For the extension, follow the [VS Code guide](lang/editor/vscode/README.md) in its own directory.

## Find your way around

| Change | Start here |
| --- | --- |
| Understand the language | [Specification](lang/SPEC.md), [samples](lang/SAMPLES.md) and [decisions](lang/DECISIONS.md) |
| Explain a type error | [Checker](lang/checker/README.md) and `lang/checker/explain.mjs` |
| Change code generation or JavaScript wrappers | [Compiler](lang/compiler/README.md) |
| Add tests, laws or generators | [Verifier](lang/verify/README.md) |
| Improve a library operation | [Library guide](lang/stdlib/README.md), matching example under `lang/examples/reference` |
| Improve a command | `lang/project/help.mjs` and its CLI tests |
| Help editor and agent users | [LSP](lang/editor/README.md), [MCP](lang/agent/README.md) and [guide](lang/SKILL.md) |
| Improve human documentation | [Guides](docs/README.md) and `site/` |

## Work on documentation

Run `npm run docs:dev` and open [the local site](http://127.0.0.1:4173). Stop the server with Ctrl+C. `npm run docs:build` writes the portable site to `dist/`. The build needs Git to run the [architecture checks](docs/implementation.md) in disposable repositories. Keep generated files out of commits.

Write guides in `docs/`. Register a new guide in `site/pages.mjs` and link it from [the guide index](docs/README.md). Use relative Markdown links. Give every runnable Cork example a distinct section heading and a `crk` fence. The site compiles the example and uses the heading to open it in the playground. A leading section number such as `2.` stays in the guide. The playground omits it from lesson titles and new Edit links, and accepts the original numbered links. Label fragments explicitly. Run every code block in the docs tests or mark it **not checked** and test for that label. See `lang/docs-guides.test.mjs` and `lang/docs-examples.test.mjs`. A runnable example should have a result, a test or a law.

Keep examples small enough to modify. Explain a surprising result and show the next edit a reader can try. Add tests for a new interaction, including the narrow layout.

Maintain [Primeros pasos](docs/getting-started-es.md) by hand alongside [Get started](docs/getting-started.md). When the English guide changes, review the Spanish instructions, version references and links in the same change. Copy code blocks unchanged. The docs tests compare the preview versions, upgrade links and code blocks in order. They run the install example with the archive built from the checkout. Keep the lesson and download headings in `site/pages.mjs` in sync with each translation.

## Send a change

1. Describe the behaviour you want. For a language change, include the smallest program whose meaning would change. Discuss major syntax or compatibility changes before building them.
2. Add a regression test or an executable example. Put tests beside the implementation. Keep each change focused.
3. Run the relevant checks above and include the commands and results in your pull request. Mention anything you could not run.
4. Update user-facing help, the [design record](lang/DECISIONS.md) for semantic or compatibility decisions, and the [changelog](CHANGELOG.md) for visible changes.

Remove private paths, credentials and customer data from examples and logs. Follow the [code of conduct](CODE_OF_CONDUCT.md). For sensitive reports, read [the security policy](SECURITY.md).

## Protect existing applications

Follow the [Stability Charter](docs/stability.md). Add a class A–E assessment
with a sanitised before-and-after case in `scripts/stability/changes/` for each
user-facing pull request. Record migration and rollback even when the action is
to retain the current pin. Run `npm run test:compat` and `npm run test:all`.
Preserve historical contracts. A passing snapshot is one input to review.

## Planned waves and work packets

<a id="planned-waves-and-work-packets"></a>

This process applies to contributors and automated agents working through Cork's planned waves and work packets. Occasional contributors are welcome to open an issue first; small bug reports and documentation fixes do not need to follow the whole process. See [governance](docs/governance.md).

### 1. Invariant

Builders are never idle, and their work closes waves and work packets (WPs) on the plan. Every branch or PR names the WP or wave it serves. Repair, cleanup or infrastructure work counts only when it names the WP it unblocks.

### 2. Measure

Progress is measured only by waves and WPs. A WP counts to the degree that the behaviour assertions and specs it defines pass, and it is done when all of them pass on the integration branch. Issues, PRs and merges are never counted, because splitting work inflates them. A WP with no defined assertions is "unmeasurable" until assertions are written. There are no throughput or pace targets.

### 3. Builder rules

- Keep at most 2 waiting PRs (pushed work packets with CI or review pending) per builder pane, in separate worktrees, and never wait on CI or review. Anything beyond 2 stays local until one merges or closes.
- Before opening a PR, run a DeepSeek (\`codex-deepseek\`) self-check of the diff and fix what it finds (this is not a gate). Fix rounds and red-CI fixes go to DeepSeek (\`codex-deepseek\`) instead of Sonnet.
- Write "Done when" and the acceptance assertions before coding.
- Keep PRs to about 400 changed lines or fewer.
- Allow at most 2 BLOCKING fix rounds per PR. On the second BLOCKING fix round, write down the assumption the failed fixes share and test it before a third attempt, which goes in a split or escalated PR.
- Reviews start on push, in parallel with CI. Findings are marked BLOCKING or MINOR, and only BLOCKING findings fail a review or count as a round.

### 4. Supervisor kernel

Every supervisor run opens with five questions:

1. What is the next plan item, and who owns it?
2. What has each builder produced since the last run?
3. What blocks each PR?
4. Is plan work coming first?
5. Is there anything only the owner can decide?

Every run ends with a real, checkable action, or "NO ACTION:" with evidence. A builder being busy is not an action.

An outside check verifies this and raises an alarm on any breach of these invariants:

| ID | Breach |
| --- | --- |
| I0 | Unlinked work: work that does not name the WP or wave it serves, or the WP it unblocks. |
| I1 | A builder is idle for more than 10 minutes while plan work is available. |
| I2 | A PR is over the size cap or the fix-round cap. |
| I3 | A builder is waiting on CI or review with no second packet. |
| I4 | A supervisor reports an action that cannot be verified. |
| I5 | A builder is stuck on a permission prompt. |

### 5. Reviews

Reviews use one hostile Opus 5.6 (`claude-opus-5-6`) read-only review of the full PR diff on the exact head, with no leave-out list or other exclusions. When Opus 5.6 cannot run because of a Claude usage limit, `codex-deepseek` (direct API) runs the single review with the same hostile prompt over the full diff; a DeepSeek verdict counts only when the Opus attempt failed with a usage-limit error, and the reviewer that ran is logged. When a PR head changes only by a rebase and the normalized `git diff base...head` patch-id is identical to the reviewed head, the existing Opus PASS carries over without a new review; any content change requires a fresh review.
