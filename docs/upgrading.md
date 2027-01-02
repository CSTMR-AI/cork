# Upgrade Cork

Choose a compiler by revision as well as package version. The released line on `main` is **0.1.0-preview.2**. The baseline at `223fb7614328e1ce99e6d8a29f020f234e606652` reports **0.1.0-preview.3**. This development build reports **0.2.0-preview.3**. They differ in what they accept and how generated applications behave.

## Compare two pins

Keep two clean copies with identical inputs. Record the archive, lockfile, Git commit if available and `compiler` digest from `cork version --json`. Use the local command for each pin from the project directory.

~~~sh
cork version --json
cork check --suggest --json
cork verify --all --fresh
cork build
~~~

Compare declarations, wire values, host calls and independent application tests. Keep each runtime with its generated modules and providers, in separate processes with separate test data. Save the original source, compiler, lockfile and output together. Restore that set and rerun the original tests for rollback. See the [Stability Charter](stability.md).

## Preview 1 to preview 2

**0.1.0-preview.1 → 0.1.0-preview.2.** If the application depends on the local `@dgroch/cork` archive, replace it with [the scoped archive](getting-started.md#install-in-an-application) for `@cstmr-ai/cork`. Update the lockfile, hard-coded paths such as `node_modules/@dgroch/cork/lang/cork` and editor settings to use `@cstmr-ai`. Keep one compiler installed. Both provide `cork` and `crk`. Keep `.crk` files and `crk.json`.

Reinstall from the lockfile. Confirm both commands report the intended version and rerun the comparison. To revert, restore the original dependency, paths, archive and lockfile, reinstall and use the old generated tree.

## Preview 2 to the preview 3 baseline

**0.1.0-preview.2 → 0.1.0-preview.3 at `223fb76`.** Replace the preview 2 archive with one built from that pin. Keep source and manifests unchanged for the first run. If a standalone foreign callback shares a name with a prelude operation such as `decode`, verify the host receives the declared name. Remove any workaround for the previous name handling after comparing both builds.

Try `cork verify --all --fresh --summary` separately. Preserve the ordinary output for scripts that expect it. Feedback is opt-in. Keep a v2 reader with v2 evidence exports. To revert, remove new `Trace` imports and summary flags, restore the preview 2 installation and output, then repeat the host tests.

## The unreleased breaking preview on develop

The [changelog](../CHANGELOG.md#breaking-changes) lists the breaking changes in **0.2.0-preview.3**. Check all seven cases even when moving straight from preview 2.

### Hidden records

**Class D · newly rejected source.** Consider `Billing` exporting a hidden record `Secret` and `Tag(..)`, where a constructor of `Tag` also happens to be called `Secret`. Earlier pins could let callers access the record directly. This build reports `hidden record Billing.Secret`, including for flat imports.

- **Before** · A caller creates a `Billing.Secret` with `{ amount: 42 }` or reads `x.amount`.
- **After** · Define and export `make` and `read` in `Billing`. Validate inputs there. Call `Billing.make(42)` and `Billing.read(x)`. Move record patterns and updates into the owner too. The constructor still creates a `Tag`.
- **Verify** · Run the comparison on both pins. Confirm direct access fails on the candidate and `Billing.read(Billing.make(42))` returns `42` for the valid case on both.
- **Rollback** · Restore the previous source and installation together with the generated output. The owner functions can also run on the old pin.

### Ambiguous service keys

**Class D · newly rejected startup.** JavaScript hosts supplying services with the same final name must use full keys for both. Count dependencies introduced by providers too. Unique short keys still work.

Full keys work at runtime on preview 2 and the preview 3 baseline (`223fb76`). Their generated TypeScript declarations can still reject the call with `TS2345` because they require a short `Charge` key.

- **Before** · Both `start({'A.Charge': a, Charge: b})` and `start({Charge: a, 'B.Charge': b})` could start.
- **After** · Use `const app = await start({'A.Charge': a, 'B.Charge': b})`. Keep each provider paired with its own service.
- **Verify** · Rebuild and type-check the updated client against the candidate declarations. On both pins exercise each method in JavaScript, inspect which provider received each call and await `app.stop()`. On the candidate both mixed forms reject with a `TypeError` naming the ambiguous key and the full alternatives.
- **Rollback** · Keep the original typed client. Restore it with the prior host, lockfile, compiler and generated tree. Repeat the dispatch tests.

### Falsy exceptions from the host

**Class E · changed behaviour.** A Console callback, provider initializer or database adapter can throw a falsy value such as `null`. Previously an application call could appear successful even after a rollback. The generated application now rejects with `CrkDefect`. Typed failures still arrive as `Err`.

**Before**, a caller using `consume(await app.log())` could see `Ok(42)` when the printer threw `null`. **After**, handle rejection separately at the promise boundary. Apply the same distinction to startup failures.

~~~js
async function logOnce(app, consume, reportFailure) {
  let result
  try {
    result = await app.log()
  } catch (error) {
    if (error?.name !== 'CrkDefect') throw error
    return reportFailure(error.cause)
  }
  return consume(result)
}
~~~

**Verify** with a test function that prints and returns 42. A working printer should still yield `Ok(42)`. Inject `throw null` in the print callback and check that the new build rejects with cause `null`. For a failing commit check rollback, cleanup and stored migration versions. See [#23](https://github.com/CSTMR-AI/cork/issues/23) for the separate inline transaction case.

**Rollback** by draining the candidate, reconciling durable effects before replay and restoring the previous deployment and lockfile as a unit. Throw `Error` objects in adapters on both pins to avoid the old false success.

### Opaque error payloads

**Class D · newly rejected source.** At `fc34e15`, the fix for [opaque error payloads, #9](https://github.com/CSTMR-AI/cork/issues/9) was pending in [PR #31](https://github.com/CSTMR-AI/cork/pull/31). This checkout rejects `error Bad(Secret)` when `Secret` is opaque, even inside a container or another error union.

[Project the value into a transparent record](migration.md#use-transparent-error-payloads) in the owning module. Update handlers and adapters, then test JSON round trips and host responses on both pins. To roll back, restore the previous source, compiler, lockfile, generated files, adapters and matching data together.

### Constant initialization cycles

**Class D · newly rejected source.** A constant could pass checking and building on `9c77c01` and then exhaust the frame limit on first use. Follow the [cycle reported by the checker](syntax.md#constants-and-equations) to the method or state initializer that reads the unfinished value. For example, if `x = read(true)` calls `read(_) = x`, change the method to return an independent input such as `read(_) = seed` with `seed = 42`. Moving the same dependency into a helper still creates a cycle.

A constrained constant whose initializer reaches the same constant again with different evidence is refused too, although it passes `check` and `build` on the previous pin: for example `value : a -> Int given Value(a)`, whose initializer calls `obtain()`, where `Value(Bool)` implements `obtain` by reading `value(0)` and `Value(Int)` does not read `value`. Move the shared part into a function, such as `value(x) = ...`, or declare a separate constant for each type.

Run `cork check --suggest --json`, `cork verify --all --fresh` and `cork build` on both pins. Exercise the first read and compare its value. To roll back, restore the previous compiler, lockfile and generated files together. Keep the acyclic source on the old compiler too.

### Stopping from a callback

**Class E · changed behaviour.** A callback can call `app.stop()` before its call has waited for anything. Previously `stop()` resolved at once and the call ran on, often to `Ok`. Cancellation is now requested at once and takes effect at the call's next wait, so a call that reaches none keeps its result. There are two exceptions, which reject with `CrkCancelled`: a body that has not started does not run, as when reading an argument stops the application, and a call that stops while acquiring a resource releases it without running its body. `stop()` resolves after the call settles. [Update the host](migration.md#stop-an-application-from-its-own-callback) if it awaits `stop()` inside a callback or expects `Ok` from that call.

- **Verify** · Call `app.stop()` from the first callback of a test call, then return a promise that settles later. The old build resolves `stop()` first. The new one rejects the call with `CrkCancelled` and resolves `stop()` afterwards.
- **Rollback** · Drain the candidate and restore the previous deployment and lockfile as a unit. Call `stop()` outside callbacks to get the same result on both pins.

### Defects inside ensure

**Class E · changed behaviour.** Earlier pins let a racing sibling keep running while the cleanup of a failed transaction waited, and a cleanup or rollback that threw became the reported error. This build cancels the sibling before the cleanup and reports the first defect.

- **Before** · A commit that throws inside `ensure` can leave the sibling's later writes in the store.
- **After** · The sibling is cancelled first. Move work that must happen into the cleanup, or run it after the call rejects. The [migration example](migration.md#stop-relying-on-sibling-work-after-a-defect) shows the case.
- **Verify** · With isolated test data, make commit throw and compare the rows and the rejection's cause on both pins.
- **Rollback** · Restore the previous compiler, lockfile and generated files together.

### Providers for built-in services

**Class D · newly rejected source.** Earlier pins accept a provider declared for the built-in `Clock` or `Console` and then ignore it. Calls still reach the host, although the `with` block removes the service from `needs`. This build reports `Clock is built in and the host supplies it, so a program cannot provide it`.

- **Before** · `with Clock = fixed do Clock.now() end` checks with no `needs` and reads the host clock.
- **After** · Declare a service of your own, give it a provider that `needs Clock` and a fixed provider for tests. The [migration example](migration.md#replace-a-provider-for-clock-or-console) shows both.
- **Verify** · Run `cork check` on both pins. Only providers of `Clock` or `Console` should be newly refused. After migrating, run `cork verify --all --fresh` and `cork build`.
- **Rollback** · Restore the previous source, compiler, lockfile and generated files together.

## Projects using early M1 builds

The preview 3 baseline had no nested modules. Earlier development builds accepted these cases. For each edit, change exports, imports, `uses`, qualified references and host imports together.

| Earlier code | Edit | Verify on the new pin |
| --- | --- | --- |
| A child `Billing.Prelude` | Rename it to `Billing.Helpers`. Change your `Prelude.rate()` to `Helpers.rate()`. Leave built-ins like `Prelude.Clock.now()` alone. | Check that `reserved module name Prelude` clears and test both calls. The top-level name was already reserved. |
| `type Charge` beside `module Charge` | Rename the type to `ChargeAmount` and update its annotations. Check selective imports too. | Check that `name collision Charge` clears and an outside caller still reaches the intended module. |
| `import Charge (rate)` beside a different child `Charge` | Rename the child to `LocalCharge` or remove an unused import. | Check that `ambiguous qualifier Charge` clears and verify both targets by return value. |

Run fresh verification and rebuild after each edit. Break any cycles through sibling re-exports. Compare architecture only between revisions the compiler can load. For rollback restore the matching pre-rename source, M1 compiler, lockfile and complete generated tree, then retest host imports.

For the earlier change of project name and compatible tooling, see [Move from Crk](migration.md).
