# Nested modules and architecture diffs

On `develop`, a file can give clients a small public API while keeping related helpers private. Start with one file. Then compare a change to the [to-do project](examples.md) across two revisions.

## Hide a helper inside a file

Save this program as `Cards.crk`. The top-level module name must match the filename, including case. Keep the indented children in the same file.

~~~crk
module Cards export (Labels, main)
  module Names export (clean)
    clean : Text -> Text
    clean(raw) = trim(raw)
  end

  module Labels export (greet)
    greet : Text -> Text
    greet(raw) = "Dear " <> Names.clean(raw)
  end

  main : () -> Text
  main() = Labels.greet(" Ada ")
end
~~~

Run `cork run Cards.crk` to see `"Dear Ada"`. Work outwards from `clean` to see who may call it.

1. `Names` exports `clean`, so its sibling `Labels` can call `Names.clean`. Removing `clean` from that header breaks the call.
2. `Cards` exports `Labels` but omits `Names`. An outside Cork module can import `Cards.Labels`. The checker rejects an outside import of `Cards.Names`. A private ancestor hides the whole branch.
3. A child has no implicit access to the parent’s functions or views. Importing the parent can form a cycle ([#13](https://github.com/CSTMR-AI/cork/issues/13)). Put shared operations in a separate module that both callers can depend on.

An export list also controls data access. For a transparent type, `Card` hides the representation and `Card(..)` exposes its fields or constructors. An opaque declaration permits only the bare type export. An exported constructor named `Secret` for another type gives no direct access to a hidden `Secret` record on this build. Read the [exceptions to opacity](guarantees.md#opaque-records).

## Call from another file

Choose **one** of these headers in the caller. Each row gives the spelling of the call in that file.

| Header line | Call |
| --- | --- |
| `import Cards` | `Cards.Labels.greet("Ada")` |
| `import Cards (Labels)` | `Labels.greet("Ada")` |
| `import Cards.Labels (greet)` | `greet("Ada")` |
| `uses Cards.Labels` | `Cards.Labels.greet("Ada")` |

A selective import keeps the full qualifier available. With `import Cards.Labels (greet)`, you can also call `Cards.Labels.greet("Ada")`.

Put `uses` and imports after the module header, before definitions. With `uses A, B.C`, qualified references to those dependencies are available. List each explicit import in `uses` and import it without a selective list. The checker applies privacy and cycle checks to both forms. A cycle through a sibling re-export also fails.

Keep type names distinct from nested module names in the same scope. Avoid binding an imported qualifier and a child to different modules with the same name. The implicit module `Prelude` is reserved at every depth. Provider bindings can use dotted paths on both sides, as in `with Billing.Payments.Charge = Billing.Payments.fixed do`.

## Pass on a nested module’s API

To share the whole public API, import the top-level module and list it in the export header. Save this as `Relay.crk` beside `Cards.crk`.

~~~text
module Relay export (Cards)
import Cards
~~~

A caller with `import Relay` can now use `Relay.Cards.Labels.greet("Ada")`. The same header works with `import Cards (Labels)` or `uses Cards`. Selecting `Labels` lets you use that short name inside `Relay`, but you cannot re-export it as `export (Labels)`.

If you import only `Cards.Labels`, with or without `(greet)`, neither `Cards` nor `Labels` is available to export. Export lists reject dotted names such as `Cards.Labels`. They also reject selectively imported functions such as `greet` and selectively imported published views ([#15](https://github.com/CSTMR-AI/cork/issues/15)).

To share just the greeting, export a local wrapper instead. With this version of `Relay.crk`, the caller uses `Relay.welcome("Ada")`.

~~~text
module Relay export (welcome)
import Cards.Labels (greet)

welcome : Text -> Text
welcome(raw) = greet(raw)
~~~

## Read a module card

Run `cork card` in a project or pass its directory. The listing covers public modules in the source directory. Use `cork card Cards.Labels` for one public module. A named request can also select a checked dependency outside that directory. For a machine-readable snapshot, `cork card --json` returns the project `revision`, `warnings` and a `cards` array in module name order. Even a single-module request checks the whole project. If that fails, read `diagnostics[0].suggestion` for a repair or the next step to investigate. The text command prints the same suggestion.

For example, if `import Text (words)` conflicts with a local `words` declaration, use `import Text` and refer to the library function as `Text.words`. If the same name appears twice in the module’s export list, remove the duplicate entry. Check the project after the change.

- **Checked facts** describe public signatures, types, table ownership, published views and dependencies. Required services come from the public signatures, including methods, providers and view reads. A grant bounds a specific export. An empty bound permits no services. An absent bound leaves the signature rules in force. A grant alone does not require a caller to supply that service.
- **Contracts and laws** list declared checks. Each has status `not run` because card neither runs verification nor loads JavaScript adapters. Use `cork verify --all --fresh` in a trusted project to obtain results.
- **Commentary** contains [adjacent comments](documenting.md) on the header and public declarations. Treat these and check titles as authored text. Review them before sharing.
- **Omitted** lists what you cannot infer from the card. A bare type export hides its fields and constructors. Owned table names record responsibility. Clients can read published views and call exported operations.

The dependency lists distinguish imports, `uses` and public children. When a reference reaches another module outside those lists, `facts.dependencies.implicit` names the resolved modules. For example, a reference to a sibling’s `B.y` in `App.A` adds `App.B`. Private dependencies appear as `(private)`. A headerless file’s implicit `Main` and modules under a private ancestor have no public card.

### Change one module using a dependency card

In a disposable copy of [the to-do project](examples.md) at `examples/m3-todo/cork`, the editing context was `src/TodoApp.crk` and the result of `cork card Todos.Store --json`. The compiler read the dependency to check the project. The edit used only its card. The task was to return false for a missing task while preserving the existing operation for callers that need the typed failure.

First insert this example before the final `end` of TodoApp. Checking the project reported `UNKNOWN_NAME` for `try_complete`.

~~~text
  test "try_complete handles a missing task and completes a present task" do
    expect try_complete(1) == false
    id = add("Read")
    expect try_complete(id) == true
    expect get(id) == Some({ id: id, title: "Read", done: true })
  end
~~~

The card gave `complete : Int -> Unit needs Database fails Todos.Store.NotFound` and the error payload `NotFound(Int)`. Add `try_complete` to the export list and insert this definition before `remove`. The match handles the one declared failure. Database remains a requirement.

~~~text
  try_complete : Int -> Bool needs Database
  try_complete(id) = match attempt do
    Todos.Store.complete(id)
  end do
    Ok(_) -> true
    Err(Todos.Store.NotFound(_)) -> false
  end
~~~

Only TodoApp changed. The project checked and `cork verify --all --fresh --summary` passed five examples with the simulated database, including the new one. The [guide test](../lang/docs-examples.test.mjs) repeats this edit in a temporary directory.

## Review a change against Git

From a project directory with `crk.json`, use `cork arch diff --base HEAD` for uncommitted changes. Replace `HEAD` with a local branch, fetched ref or commit to compare the working tree with that revision. From this repository’s root, pass the project directory explicitly.

~~~sh
node lang/cork check examples/m3-todo/cork
node lang/cork arch diff --base HEAD examples/m3-todo/cork
node lang/cork arch diff --base HEAD examples/m3-todo/cork --json
~~~

In a disposable copy with Git history, change `publishes view done_view` in `examples/m3-todo/cork/src/Todos.crk` to `publishes view done_view from removed`. Both tables contain Bool values. The project still checks, but the diff prints `~ export Todos.Store.done_view`. Look for that name in `exports.changed` in JSON. Undo the edit after comparing. The diff exits zero even when it finds changes.

- **Modules and visibility** show additions, removals, changes and moves between public and private visibility.
- **Exports and representations** cover names, kinds, signatures and exposure via `(..)`. Replacing a function by a constant or changing a type parameter can change an export. Editing only a hidden field leaves its public signature unchanged.
- **Dependencies** include imports, declared dependencies, qualified references and module re-exports. A local service call alone creates no edge to an unrelated module. Separately, a project check warns at eight importers, or five for `Common`, `Shared`, `Core` and `Utils`. The warning alone leaves the check successful.

## What to review by hand

The compiler must parse and link the modules in both snapshots. The diff can miss an unresolved function name in a body or report a changed export without flagging an unknown type in its signature. Run `cork check` separately on each revision. Test each revision and its consumers, even when the diff is empty.

- [#10](https://github.com/CSTMR-AI/cork/issues/10) · Removing a public interface implementation or tightening its constraints can go unreported. The diff does track parent constraints on the interface declaration.
- [#11](https://github.com/CSTMR-AI/cork/issues/11) · Both snapshots use the working tree’s manifest settings. If `source` changed, inspect the old directory separately.
- [#17](https://github.com/CSTMR-AI/cork/issues/17) · A private constructor named `Errors` or `Fn` can make equivalent built-in spellings look different.
- [#18](https://github.com/CSTMR-AI/cork/issues/18) · Reordering or repeating error-union members can produce a false change.

See [source modules in the specification](../lang/SPEC.md#32-source-modules) and [table ownership](tables.md).
