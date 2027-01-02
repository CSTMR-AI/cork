# Move from Crk (historical)

For version changes, follow [Upgrade Cork](upgrading.md). This page preserves the original tooling and migration notes.

## Move from Crk

Cork now has its own distribution. The compiler still reads the same source files and manifests. Switch the toolchain separately from changes to application logic.

## What stays the same

| Surface | Compatibility |
| --- | --- |
| Source and project files | Keep `.crk` and `crk.json`. |
| Terminal | `cork` is the primary command. The package also installs `crk`. |
| Editor | Keep the `crk` language ID, settings and snippets. Install the Cork extension. |
| Generated code | Keep imports of `crk_runtime.js` and existing host conventions. Rebuild the entire output together. |
| Tools | Existing `crk_` MCP tool names and the `CRK_TSC` validation override are retained. |

## Upgrade to 0.2.0-preview.3

This is a breaking preview. The earlier preview 3 pin was `0.1.0-preview.3`.
Both that pin and preview 2 accepted the seven cases below. Check your
[record access](#move-hidden-record-access-into-the-defining-module),
[service keys](#qualify-colliding-service-keys),
[handling of host defects](#handle-rejected-application-calls),
[error payloads](#use-transparent-error-payloads),
[stops requested by callbacks](#stop-an-application-from-its-own-callback),
[defects inside `ensure`](#stop-relying-on-sibling-work-after-a-defect) and
[providers for built-in services](#replace-a-provider-for-clock-or-console). Also check for [constant initialization cycles](upgrading.md#constant-initialization-cycles) through methods or provider state,
and for a constrained constant that reaches itself with different evidence.
Keep the previous compiler, lockfile and output available while testing.

## Rename a preview module called Prelude

Some M1 development builds accepted a nested module named `Prelude`. Cork now reports `reserved module name Prelude` at any such declaration. The pinned preview 3 already rejected that name at the top level.

1. Rename the module, for example from `Billing.Prelude` to `Billing.Helpers`. Keep nested modules in the parent file. For a top-level module, rename `Prelude.crk` to match the new name.
2. Update the parent export list, imports, `uses` clauses and references to your declarations. Change a call to your own `Prelude.rate()` to `Helpers.rate()`. Keep built-in references such as `Prelude.Clock.now()` unchanged.
3. Run `cork check`, `cork verify --all --fresh` and `cork build`. Check host imports for renamed modules. For `cork arch diff`, choose a base revision that already includes the rename so both snapshots can load.

To roll back, restore the previous source, compiler pin and generated files together.

## Move hidden record access into the defining module

The `0.1.0-preview.3` pin could accept direct access to a hidden record when another type exported a constructor with the same name. This affects flat imports as well as nested imports in M1. Check for `hidden record` diagnostics with `cork check --suggest --json`.

Keep the constructor for its own type. Move record literals, updates, field reads and record patterns into the module that defines the record. Export functions that create valid values and return the information callers need. For a flat import, define and export these functions inside `Billing` alongside `Secret` and `Tag(..)`.

~~~text
make : Int -> Secret
make(n) = { amount: n }
read : Secret -> Int
read(x) = x.amount
~~~

In the caller, replace `{ amount: 42 }` with `Billing.make(42)` and `x.amount` with `Billing.read(x)`.

You can make these edits on the previous compiler. Run `cork check`, `cork verify --all --fresh` and `cork build` on both versions. Retain the prior pin until migration is complete. To roll back, restore the prior source, compiler and generated files together.

## Qualify colliding service keys

If two services end in `Charge`, the short key is ambiguous even when the
other key is fully qualified. Include dependencies introduced by providers
when checking uniqueness. A unique short key still works.

~~~js
// Before, either mixed supply could start.
// await start({'A.Charge': a, Charge: b})
// await start({Charge: a, 'B.Charge': b})

// After, name both services in full.
const app = await start({'A.Charge': a, 'B.Charge': b})
~~~

Rebuild the modules and declarations. On both pins, start the application
with both full keys, check that each provider receives the expected calls
and await `app.stop()`. On the new pin, both mixed supplies must reject
with `ambiguous service key Charge. Use A.Charge and B.Charge`.
To roll back, restore the previous host, lockfile, compiler and generated tree.

## Stop relying on sibling work after a defect

Before, a commit that threw inside `ensure` let a racing sibling keep running
while the cleanup waited, and a cleanup that threw became the reported error.
Now the sibling is cancelled first and the call reports the commit's exception.

~~~text
save() = race do
  ensure do
    transaction update do rows.write(1, 7) end
  cleanup status do
    Clock.wait(milliseconds(1))
  end
  rows.write(2, 8)
end
~~~

If the commit throws, row 2 used to be written and now is not. Move work that
must happen into the cleanup, or run it after the call rejects. Hosts that
match on the reported error should expect the first one.
A rollback that throws no longer replaces an earlier defect. After a typed
failure, such as `WriteConflict`, a rollback that throws is reported as before.

## Handle rejected application calls

Suppose `app.log()` prints a line and returns 42. A host with
`print() { throw null }` could receive `Ok(42)` from `await app.log()`.
The new runtime rejects the promise with `CrkDefect` and a null cause.
Keep handling typed failures as `Err`. Handle defects at the promise boundary.

~~~js
// Before
// consume(await app.log())

// After
async function logOnce(app) {
  let result
  try {
    result = await app.log()
  } catch (error) {
    if (error?.name !== 'CrkDefect') throw error
    reportFailure(error.cause)
    return
  }
  consume(result)
}
~~~

Run the two builds in separate processes with their own runtime and test
data. Check a successful print and a throw on each. A database adapter
could also have rolled back despite apparent success. Inspect rows and
migration versions before retrying. To roll back, drain the new application
and restore the previous deployment and lockfile together. Have callbacks
throw `Error` objects to avoid false success on the old pin.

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

## Stop an application from its own callback

Suppose a foreign callback calls `app.stop()` on a fatal error before its call
has waited for anything. The old runtime resolved `stop()` while the call was
still running, so a host could close resources that were in use. The new one
requests cancellation of the call and resolves `stop()` only after the call and
its cleanup end. The request takes effect at the next wait. A call that reaches
no further wait keeps its result, with two exceptions that end in
`CrkCancelled`. A body that has not started does not run, as when reading an
argument stops the application. A resource that is being acquired is released at
once, without running its body.

~~~js
// Before: the callback waited for a stop that ignored its own call
// async lookup(id) { await app.stop(); throw new Error('fatal') }

// After: request the stop, then let the callback finish
let stopped
async function lookup(id) {
  stopped = app.stop()
  throw new Error('fatal')
}
// Close resources outside the callback, once stopped has resolved.
~~~

Do not await `stop()` inside a callback. It waits for that callback, so neither
can finish. The old runtime already behaved this way once a call had waited for
anything. A stopped call that waits again now rejects with `CrkCancelled` where
it could return `Ok`. To roll back, drain the new application
and restore the previous deployment and lockfile together.

## Replace a provider for Clock or Console

A provider declared for `Clock` or `Console` was accepted and then ignored. Calls reached the host although the function no longer listed the service in `needs`. The checker now refuses the declaration.

Before, this passed `cork check` and read the real time:

```text
provider fixed : Clock do
  wait(d) = ()
  hold(d) = ()
  now() = 42
end
main : () -> Int
main() = with Clock = fixed do
  Clock.now()
end
```

After, declare a service of your own and list `Clock` where the host is used:

```cork
service Time do
  now : () -> Int
end

provider system_time : Time needs Clock do
  now() = Clock.now()
end

provider fixed_time : Time do
  now() = 42
end

stamp : () -> Int needs Time
stamp() = Time.now()

main : () -> Int needs Clock
main() = with Time = system_time do
  stamp()
end

test "the time can be fixed" with Time = fixed_time do
  expect stamp() == 42
end
```

In a test that only needs simulated time or printed lines, remove the provider. Tests already start with a simulated clock, and `snapshot(Console)` returns the lines printed.

To roll back, restore the previous source, compiler pin, lockfile and generated files together.

## Evaluate preview 3

These steps cover the earlier `0.1.0-preview.3` pin.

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
