# Guarantees and limits

A successful `cork check` tells you about the Cork source it checked. For a project-wide decision, check from the manifest directory. Checking a single file follows its imports and can leave other callers unchecked. See the [roadmap](roadmap.md) for the differences between the released line and this development build.

## What each check establishes

| Question | Evidence | What still needs review |
| --- | --- | --- |
| Can this call print or return a typed failure? | The checker tracks declared services and typed failures through calls. A caller must supply or handle them, or declare what escapes. | A service can do more than its name suggests. An exception in the host can escape as a defect. |
| Did we cover the new variant? | Pattern coverage catches missing cases. | A wildcard can give a new case the wrong answer. |
| Can a client reach a private helper? | The checker resolves imports through export lists and rejects import cycles, including [nested modules](modules.md) on this build. | JavaScript and direct access to generated files lie outside Cork’s module checks. |
| Can a reader change a row? | The checker restricts direct table access to the owner and permits only reads through [published views](tables.md). | The owner’s API can still allow an incorrect change. Host code can call the raw adapter. |
| Does the rule work? | `verify --all --fresh` runs examples and laws. **Sampled** covers accepted generated inputs. **Exhaustive** covers the enumerated domain for that claim. | A generator may miss a case. Even an exhaustive test can assert the wrong rule. |

Check real adapters separately. A simulated clock or store cannot establish that an external operation will cancel, commit or recover correctly. Use trusted code for build, run and verification because these can load JavaScript.

## Opaque records

In checked Cork source, a module can export a type name while hiding its fields. A direct record literal, update, field read or pattern outside the owner is normally rejected by the checker. Put validation in an exported factory and test what happens at every input boundary. Two cases matter when choosing a compiler.

- Earlier pins allowed direct access when a different type exported a constructor of the same name. This build rejects that access. See the [upgrade steps](upgrading.md#hidden-records).
- [#9](https://github.com/CSTMR-AI/cork/issues/9) reports a separate path. On `develop` at `fc34e15`, a consumer can declare an error carrying an opaque record and decode an error union to obtain the record without calling the owner’s factory. [M4, PR #31](https://github.com/CSTMR-AI/cork/pull/31) rejects that declaration as of `79cd181`. Check the issue and the revision you use before relying on this boundary.

## Known issues by task

These reports describe specific cases. Follow the links for current status and compare with your compiler pin.

### Reviewing an architecture diff

[Architecture diffs](modules.md#what-to-review-by-hand) can miss public implementation requirements ([#10](https://github.com/CSTMR-AI/cork/issues/10)) and use the working tree’s source directory for both revisions after a manifest edit ([#11](https://github.com/CSTMR-AI/cork/issues/11)). Equivalent built-in spellings with a same-named private constructor ([#17](https://github.com/CSTMR-AI/cork/issues/17)) and reordered or repeated error-union members ([#18](https://github.com/CSTMR-AI/cork/issues/18)) can look like changes.

### Resolving a module name

- [#13](https://github.com/CSTMR-AI/cork/issues/13) · A child cannot simply read its parent’s published view. Adding a parent dependency can form a cycle.
- [#15](https://github.com/CSTMR-AI/cork/issues/15) · A selective import cannot re-export a published view or function by name. With only `import Todos.Store (add)`, you cannot export `add`, `Store` or `Todos`. To [pass on the public API](modules.md#pass-on-a-nested-modules-api), use `module Relay export (Todos)` with `import Todos`. For a single operation, export a local function that calls it or reads the view.
- [#20](https://github.com/CSTMR-AI/cork/issues/20) · Listing a selectively imported value in the export header can report “unknown or private name” even when the original module exports it.
- [#19](https://github.com/CSTMR-AI/cork/issues/19) · A rejected re-export of a private sibling names that module but omits its owner.

### Debugging storage

- [#22](https://github.com/CSTMR-AI/cork/issues/22) · Passing a table as a value can report an unknown name. Use it as the receiver of a direct operation.
- [#23](https://github.com/CSTMR-AI/cork/issues/23) · When an inline transaction’s commit throws inside `ensure`, a racing sibling can still write while cleanup waits. A second exception during cleanup can mask the first. Inspect persisted state before retrying.
- An asynchronous adapter lets other work run between two operations outside a transaction. [Use a transaction](tables.md#supply-an-asynchronous-adapter) when they depend on each other.
- [#24](https://github.com/CSTMR-AI/cork/issues/24) · A user service called `Database` alongside an owned table can produce a confusing private-service diagnostic. Rename the user service.

### Running the M3 example

Use a regular file because replacement can detach a symlink ([#26](https://github.com/CSTMR-AI/cork/issues/26)). For a live row missing a title or completion flag, Cork returns `None` and the TypeScript baseline throws ([#27](https://github.com/CSTMR-AI/cork/issues/27)). The README’s relative store path can leave an untracked file at the repository root ([#28](https://github.com/CSTMR-AI/cork/issues/28)). The [gallery](examples.md) uses a temporary store.
