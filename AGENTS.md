# Working on Cork

For work on Cork's planned waves and work packets, read and follow the [contributor process](CONTRIBUTING.md#planned-waves-and-work-packets).

Use Node.js 24. Start with the [human guides](docs/README.md) and [language guide](lang/SKILL.md). For a user project, see [the starter instructions](lang/project/agent.md). This repository implements the compiler.

Read [ARCHITECTURE-OWNER.md](ARCHITECTURE-OWNER.md) for the architecture owner,
pinned baseline, packet method rules and review stop rule.

- Run `node lang/cork help` for commands. Use `node lang/cork check FILE --suggest --json` for diagnostics. Check projects from their manifest directory or pass a path.
- Read [the specification](lang/SPEC.md) and [decision record](lang/DECISIONS.md) before changing semantics. Keep code, tests, guides and any changed decisions together.
- Follow [the contributor checks](CONTRIBUTING.md). Install development tools with `npm ci --ignore-scripts`. Use focused tests while editing and `npm run test:all` for the full non-browser suite.
- Source guides live in `docs/`. The website reads command and library metadata from the compiler. Change the source of those data instead of hard-coding copies in the site.
- Keep generated outputs, caches, credentials and customer data out of commits. Only execute trusted adapters and integration tests.
- Preserve the `crk` compatibility surfaces described in [migration](docs/migration.md).

For an authorised language study follow [development evidence](docs/feedback.md).
Keep synthetic controls separate from field sessions. Validate the evidence
contract and privacy boundaries with `node --test --test-isolation=none lang/feedback/*.test.mjs`.
Run `node lang/evaluation/trials/run.mjs controls` after changing the trial suite.
Never commit field bundles or launch paid model runs as part of routine tests.

## Compatibility before speed

Apply the [Stability Charter](docs/stability.md) to every user-facing change.
Preserve supported source, behaviour, diagnostics, generated public contracts and
existing pins. Include a new assessment under scripts/stability/changes for a
pull request. Never overwrite a historical snapshot to clear a failure.
Run `npm run test:compat` and the relevant negative controls. Keep experiments
opt-in. A rejected program or changed meaning needs a separate migration decision.
