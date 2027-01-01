# Working on Cork

Use Node.js 24. Start with the [human guides](docs/README.md) and [language guide](lang/SKILL.md). For a user project, see [the starter instructions](lang/project/agent.md). This repository implements the compiler.

- Run `node lang/cork help` for commands. Use `node lang/cork check FILE --suggest --json` for diagnostics. Check projects from their manifest directory or pass a path.
- Read [the specification](lang/SPEC.md) and [decision record](lang/DECISIONS.md) before changing semantics. Keep code, tests, guides and any changed decisions together.
- Follow [the contributor checks](CONTRIBUTING.md). Install development tools with `npm ci --ignore-scripts`. Use focused tests while editing and `npm run test:all` for the full non-browser suite.
- Use git flow. Start feature work from `develop` and open that pull request against `develop`. Start a release from `develop` and a hotfix from `main`. Merge a finished release or hotfix into `main` and into `develop`. `main` stays the default branch.
- Source guides live in `docs/`. The website reads command and library metadata from the compiler. Change the source of those data instead of hard-coding copies in the site.
- Keep generated outputs, caches, credentials and customer data out of commits. Only execute trusted adapters and integration tests.
- Preserve the `crk` compatibility surfaces described in [migration](docs/migration.md).
