# Move from Crk

Cork now has its own distribution. The compiler still reads the same source files and manifests. Switch the toolchain separately from changes to application logic.

## What stays the same

| Surface | Compatibility |
| --- | --- |
| Source and project files | Keep `.crk` and `crk.json`. |
| Terminal | `cork` is the primary command. The package also installs `crk`. |
| Editor | Keep the `crk` language ID, settings and snippets. Install the Cork extension. |
| Generated code | Keep imports of `crk_runtime.js` and existing host conventions. Rebuild the entire output together. |
| Tools | Existing `crk_` MCP tool names and the `CRK_TSC` validation override are retained. |

## Rename a preview module called Prelude

Some M1 development builds accepted a nested module named `Prelude`. Cork now reports `reserved module name Prelude` at any such declaration. The pinned preview 3 already rejected that name at the top level.

1. Rename the module, for example from `Billing.Prelude` to `Billing.Helpers`. Keep nested modules in the parent file. For a top-level module, rename `Prelude.crk` to match the new name.
2. Update the parent export list, imports, `uses` clauses and references to your declarations. Change a call to your own `Prelude.rate()` to `Helpers.rate()`. Keep built-in references such as `Prelude.Clock.now()` unchanged.
3. Run `cork check`, `cork verify --all --fresh` and `cork build`. Check host imports for renamed modules. For `cork arch diff`, choose a base revision that already includes the rename so both snapshots can load.

To roll back, restore the previous source, compiler pin and generated files together.

## Move hidden record access into the defining module

Preview 3 could accept direct access to a hidden record when another type exported a constructor with the same name. This affects flat imports as well as nested imports in M1. Check for `hidden record` diagnostics with `cork check --suggest --json`.

Keep the constructor for its own type. Move record literals, updates, field reads and record patterns into the module that defines the record. Export functions that create valid values and return the information callers need. For example, replace a caller's `{ amount: 42 }` with `Billing.Payments.make(42)` after defining and exporting `make` there.

You can make these edits on the previous compiler. Run `cork check`, `cork verify --all --fresh` and `cork build` on both versions. Retain the prior pin until migration is complete. To roll back, restore the prior source, compiler and generated files together.

## Use transparent error payloads

Earlier compilers accepted `error Bad(Secret)` when `Secret` was opaque.
The checker now reports `error payload requires transparent data with Eq`
even when the opaque value sits inside a list, record or another error union.

Make the payload transparent, or have the owner expose a safe projection.
For example, the owner can export `Detail(..)` and `describe` while keeping
the fields of `Secret` private.

~~~text
opaque type Secret = { code: Int, token: Text }
type Detail = { code: Int }
describe : Secret -> Detail
describe(secret) = { code: secret.code }
error Bad(Detail)
~~~

Replace `Bad(secret)` with `Bad(describe(secret))`. Wrapping the entire
secret in a record still exposes it. Update handlers, saved JSON and host
callbacks to use the new fields. Run `cork check --suggest --json`,
`cork verify --all --fresh` and `cork build` on both pins. Test the JSON
round trip and host response. For rollback, restore the previous source,
compiler, lockfile, generated files, adapters and matching data together.

## Evaluate preview 3

Keep existing source and manifests unchanged for the first comparison. Record the exact compiler digest with `cork version --json`, especially for preview 2 and research builds that share a version. Compare both toolchains on identical inputs in separate copies. Run fresh verification and independent application tests. Check generated host bindings, failure results and the order of external calls. The fix for a foreign method named `decode` keeps the JavaScript callback name intact.

Try `cork verify --all --fresh --summary` separately to see which checks came from application examples. Keep ordinary verification for consumers of the original output. Feedback stays off unless enabled. In a feedback session the summary can produce v2 evidence. Keep a v2 reader with those exports. The new reader also accepts v1 evidence.

To roll back, remove any new `Trace` imports and summary flags, then restore the old lockfile, compiler and complete generated tree together. Repeat the same behavioural tests. See the [Stability Charter](stability.md) for the limits of preview compatibility.

## Move from the first standalone preview

Cork moved from the local `@dgroch/cork` archive to `@cstmr-ai/cork`. Replace the old development dependency and update the lockfile together. Both packages provide the same commands, so keep only one compiler installed. The current VS Code extension also recognizes the earlier archive.

## Change a pinned installation

1. Record the old compiler version, dependency entry and lockfile. Run the existing application tests before changing anything.
2. Check whether your application imports the JavaScript package `crocks` directly. That package has a separate purpose. Keep it when your application needs it.
3. [Install the Cork archive](getting-started.md#install-in-an-application) as a development dependency. Remove a superseded compiler-only dependency if it provides a conflicting `crk` executable. Use the `cork` command explicitly in new scripts.
4. Change any hard-coded compiler path to `node_modules/@cstmr-ai/cork/lang/cork`. Update your editor and MCP configuration if they used the old path. Disable an older extension registering the same language before enabling the new one.
5. Run `npx --no-install cork doctor`, `npx --no-install cork check` and `npx --no-install cork verify --all --fresh` at the project root. Rebuild with `npx --no-install cork build` and run your host tests. Regenerate caches and replay tokens with the new compiler when needed.

Keep the previous installation and generated files together as a rollback unit. Do not mix runtime files from two compiler revisions. See [origins and attribution](../NOTICE.md) for the history of the split.
