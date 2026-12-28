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

## Move from the first standalone preview

Cork moved from the local `@dgroch/cork` archive to `@cstmr-ai/cork`. Replace the old development dependency and update the lockfile together. Both packages provide the same commands, so keep only one compiler installed. The current VS Code extension also recognizes the earlier archive.

## Change a pinned installation

1. Record the old compiler version, dependency entry and lockfile. Run the existing application tests before changing anything.
2. Check whether your application imports the JavaScript package `crocks` directly. That package has a separate purpose. Keep it when your application needs it.
3. [Install the Cork archive](getting-started.md#install-in-an-application) as a development dependency. Remove a superseded compiler-only dependency if it provides a conflicting `crk` executable. Use the `cork` command explicitly in new scripts.
4. Change any hard-coded compiler path to `node_modules/@cstmr-ai/cork/lang/cork`. Update your editor and MCP configuration if they used the old path. Disable an older extension registering the same language before enabling the new one.
5. Run `npx --no-install cork doctor`, `npx --no-install cork check` and `npx --no-install cork verify --all --fresh` at the project root. Rebuild with `npx --no-install cork build` and run your host tests. Regenerate caches and replay tokens with the new compiler when needed.

Keep the previous installation and generated files together as a rollback unit. Do not mix runtime files from two compiler revisions. See [origins and attribution](../NOTICE.md) for the history of the split.
