# To-do lists with an owned store

Add a task, finish it and remove it from a second process. All five CLI commands
call compiled Cork functions. The example also lets you break three module
boundaries and see which changes the compiler rejects.

Run the commands below from the repository root with Node.js 24 and Git.
The demo needs no npm install.

```sh
node examples/m3-todo/demo.mjs
```

```text
1 [ ] Pack lunch
2 [ ] Buy milk
1 [x] Pack lunch
Removed 2
1 [x] Pack lunch
```

The first two lines show additions. The next two show completion and removal.
The last line is the whole remaining list. Each run uses a fresh temporary
store and removes it on exit.

## Keep a list

```sh
node examples/m3-todo/cli.mjs --store ./tasks.json add "  Pack lunch  "
node examples/m3-todo/cli.mjs --store ./tasks.json get 1
node examples/m3-todo/cli.mjs --store ./tasks.json complete 1
TODO_STORE=./tasks.json node examples/m3-todo/cli.mjs list
node examples/m3-todo/cli.mjs --store ./tasks.json remove 1
```

Start with a new path for ID 1. The parent directory must exist. The CLI uses
`--store` first, then `TODO_STORE`, then `examples/m3-todo/todos.json`.
Each invocation builds into a temporary directory. Quote a title as one
argument and use `add -- "-starts with a dash"` for a leading hyphen.

Titles must contain 1 to 80 Unicode code points after trimming spaces, tabs,
carriage returns and newlines. IDs are positive decimal integers. Removed
tasks disappear from reads and keep their IDs. An empty list prints nothing.
Invalid input and missing items produce an error on stderr and exit 1.

## Follow a write

1. [TodoApp](cork/src/TodoApp.crk) declares `uses Todos.Store` and calls
   `Todos.Store.add`. Only code inside `Todos` can use `Todos.Internal` to
   normalize a title. An invalid title fails before the first database write.
2. [Todos.Store](cork/src/Todos.crk) migrates the counter on the first valid
   add. The insert transaction updates the counter, title, completion flag
   and removal flag together. Completion and removal check the removal flag
   in their own transactions.
3. `TodoApp.get` and `list` read published views. The list walks assigned
   IDs in reverse and prepends active tasks to return them in ID order.

The [JSON adapter](file-store.mjs) keeps a snapshot per opening. A writer
creates an exclusive sibling `.pending` file, checks for a stale snapshot
and renames the complete replacement over the store. A competing writer
can fail. Reopen the store to retry. After an interrupted write, check that
no writer is active before discarding a leftover `.pending` file.
This is a small local example. Each commit rewrites the file, listing scans
removed IDs too, and atomic replacement alone gives no power-loss guarantee.

## Check the project

```sh
node lang/cork check examples/m3-todo/cork
node lang/cork verify examples/m3-todo/cork --all --fresh
node lang/cork build examples/m3-todo/cork
node lang/cork run examples/m3-todo/cork
node --test --test-isolation=none examples/m3-todo/m3-todo.test.mjs
```

The manifest puts manual builds in the ignored `cork/build/` directory.
`run` exercises `main` with a fresh simulated database. Cork examples include
rollback after a typed failure. The Node tests also inject a commit failure,
reopen the file and retry the insert.

## Break a boundary and repair it

```sh
node --test --test-isolation=none --test-name-pattern="seeded fault" examples/m3-todo/m3-todo.test.mjs
npm run test:conformance
```

Each [fault](faults/) changes a fresh copy. The tests check clean source,
pin the exact diagnostic, restore the file and check again. The conformance
report shows the cycle, the private import and the rejected title write.

## Inspect a change to a view

```sh
node --test --test-isolation=none --test-name-pattern="arch diff" examples/m3-todo/m3-todo.test.mjs
```

This test commits a temporary project, points `done_view` at `removed` and
runs `node lang/cork arch diff --base HEAD --json` using the compiler's
absolute path from that project. Both tables store Bool, so the edit still
type-checks. The diff reports exactly one changed export,
`Todos.Store.done_view`. A reviewer decides whether the change is correct.

## Compare strict TypeScript

```sh
npm ci --ignore-scripts
npx tsc --noEmit -p examples/m3-todo/ts-baseline/tsconfig.json
node --test --test-isolation=none examples/m3-todo/ts-baseline/*.test.mjs
```

The [comparison](COMPARISON.md) explains the fault experiments and when
strict TypeScript with a small API and tests is enough.
