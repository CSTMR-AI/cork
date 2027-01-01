# What each checker sees

Both versions implement add, complete, remove, get and list. They use the same
JSON adapter, table names, migration version, title rules and bigint IDs.
A test writes a task with the Cork CLI, completes another in TypeScript and
reads it back through Cork. The CLI itself is a JavaScript host for Cork.
The TypeScript baseline exposes the equivalent operations as a library.

## Reproduce the experiments

From the repository root with Node.js 24, install the pinned tools once.

```sh
npm ci --ignore-scripts
npx tsc --noEmit -p examples/m3-todo/ts-baseline/tsconfig.json
node --test --test-isolation=none examples/m3-todo/ts-baseline/app.test.mjs
node --test --test-isolation=none examples/m3-todo/ts-baseline/faults.test.mjs
node --test --test-isolation=none --test-name-pattern="seeded fault" examples/m3-todo/m3-todo.test.mjs
npm run test:conformance
```

The [TypeScript experiments](ts-baseline/faults.test.mjs) apply one edit at
a time to disposable copies. Each runs the installed `tsc --noEmit -p tsconfig.json`
and then the unmodified behaviour tests. A passing experiment means the
observed result matched the table, including the expected test failure for
the write. The [Cork tests](m3-todo.test.mjs) check the exact diagnostics
and recovery. The lint column describes optional controls. This example
does not install or run a linter.

| Edit | Cork check | Strict tsc | TypeScript behaviour tests | Possible lint or review rule |
| --- | --- | --- | --- | --- |
| Import the app from the store, closing the cycle | Rejects with `SOURCE_ERROR` and `TodoApp -> Todos.Store -> TodoApp` | Accepts | Pass. Neither module reads an uninitialized binding. | Check the import graph for cycles. |
| Replace completion with a direct write of `"overwritten"` to the title table | Rejects with `TABLE_OWNERSHIP` and names `Todos.Store.todos_view` | Accepts | Fail. The title changed and the task is still open. | Restrict adapter access to the store and review where the adapter is passed. |
| Import the internal title helper from the app | Rejects with `SOURCE_ERROR` naming `Todos.Internal` and owner `Todos` | Accepts | Pass. The extra import has no visible effect. | Restrict imports of `internal.ts` outside the store. |

## When TypeScript is enough

[The baseline](ts-baseline/app.ts) uses a branded `TodoId`, a validated
`Title`, readonly results and separate modules. TypeScript catches passing
an ordinary bigint where a `TodoId` is required. This Cork app uses plain
`Int` for IDs. Both versions still need runtime checks on external input.

The direct-write result depends on one design choice. The app factory
receives a full `DatabaseAdapter` so it can construct the store. The
replacement call supplies a valid table name, ID and string. TypeScript
checks that signature. It has no declaration saying who owns that table.
Move construction to a separate entry point and pass the app only the
store's read and mutation methods, and TypeScript can reject access to a
missing `write` method. Restrict deep imports to keep that separation intact.

For a small app with narrow interfaces, a checked import graph and behaviour
tests, strict TypeScript can be enough. Cork adds value when a team wants
the compiler to enforce the parent export list, acyclic dependencies and
table ownership across Cork modules even as callers change.

## Limits of the proof

- JavaScript can call the raw adapter directly. Cork's ownership check ends
  at the Cork source boundary. File permissions and host access still matter.
- Neither checker proves atomic filesystem behaviour, the integrity of a
  JSON file, crash recovery or correct handling of simultaneous writers.
- A view can point at the wrong Bool table. The architecture diff flags the
  changed export. A test or reviewer must recognize the business error.
- The chosen title length, removal policy, command output and usability are
  product decisions. Both implementations can implement the wrong rule.
