# Contributing to Cork

The fastest useful contribution is a report of where you got stuck. Include the line you wrote, what you thought it meant and what Cork told you. A small reproduction beats a screenshot of a whole project.

## Run the compiler

Use Node.js 24. The compiler has no runtime npm dependencies. From the repository root, try a small check before installing contributor tools.

~~~sh
node lang/cork --version
node lang/cork check lang/examples/preview.crk
node lang/cork verify lang/examples/preview.crk --all --fresh
~~~

For a full checkout, install the pinned development dependencies. The following checks run trusted examples and build temporary test projects. No service account is required.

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
| `npm run test:docs` | Build the static site, check links and execute the guide examples |
| `npm run test:all` | Strict, package, playground and docs checks |
| `npm run test:browser` | Interaction, keyboard, layout and accessibility checks in local Chromium |
| `npm run test:offline` | All library examples through the offline browser editor |

The [release guide](RELEASING.md) covers portable ZIPs, checksums and preview downloads.

For the browser pass, set `CHROMIUM` to the absolute path of the browser. The tests use Playwright Core and do not install a browser. For the extension, follow the [VS Code guide](lang/editor/vscode/README.md) in its own directory.

## Branches

Cork uses git flow. `main` is production. `develop` is the integration branch. The repository default branch stays `main`.

| Branch | Role |
| --- | --- |
| `main` | Production. Preview downloads and the published documentation site come from here. |
| `develop` | Integration. Finished feature work lands here before a release. |
| `feature/*` | Start from `develop`. Open the pull request against `develop`. |
| `release/*` | Start from `develop`. Merge the finished release into `main` and into `develop`. |
| `hotfix/*` | Start from `main`. Merge the finished hotfix into `main` and into `develop`. |

Feature pull requests target `develop`. Release and hotfix pull requests that publish production target `main`. After a release or hotfix lands on `main`, merge `main` back into `develop` so integration includes the production commit.

Existing topic branches such as `codex/*`, `research/*`, `review/*` and `stability/*` stay in place. New feature work uses `feature/*` from `develop`.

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

Run `npm run docs:dev` and open [the local site](http://127.0.0.1:4173). Stop the server with Ctrl+C. `npm run docs:build` writes the portable site to `dist/`. Keep generated files out of commits.

Write guides in `docs/`. Register a new guide in `site/pages.mjs` and link it from [the guide index](docs/README.md). Use relative Markdown links. Give every runnable Cork example a distinct section heading and a `crk` fence. The site compiles the example and uses the heading to open it in the playground. Use `text` for fragments. A runnable example should have a result, a test or a law.

Keep examples small enough to modify. Explain a surprising result and show the next edit a reader can try. Add tests for a new interaction, including the narrow layout.

## Send a change

1. Start a `feature/*` branch from `develop`. Describe the behaviour you want. For a language change, include the smallest program whose meaning would change. Discuss major syntax or compatibility changes before building them.
2. Add a regression test or an executable example. Put tests beside the implementation. Keep each change focused.
3. Run the relevant checks above and include the commands and results in your pull request. Mention anything you could not run.
4. Update user-facing help, the [design record](lang/DECISIONS.md) for semantic or compatibility decisions, and the [changelog](CHANGELOG.md) for visible changes.
5. Open the pull request against `develop`. Open a `release/*` or `hotfix/*` pull request against `main`.

Remove private paths, credentials and customer data from examples and logs. Follow the [code of conduct](CODE_OF_CONDUCT.md). For sensitive reports, read [the security policy](SECURITY.md).
