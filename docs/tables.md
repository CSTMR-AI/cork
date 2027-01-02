# Owned tables and transactions

On `develop`, give a single Cork module authority to change a table. Publish a view for reads and a function for each allowed change. The checker enforces ownership in Cork source. Host code with direct adapter access must enforce its own access rules.

## Count cards in two steps

Save this example as `Counter.crk`. A migration seeds the counter. Each call then increments it and records that the new number has been issued.

~~~crk
module Counter export (counts_view, next, main)
  owns table counts : Int
  owns table issued : Bool
  publishes view counts_view from counts

  migration counts 1 do
    counts.write(0, 0)
  end

  transaction assign(counts, issued)

  next : () -> Int needs Database
  next() = do
    counts.migrate()
    transaction assign do
      n = match counts.read(0) do
        None -> 1
        Some(last) -> last + 1
      end
      counts.write(0, n)
      issued.write(n, true)
      n
    end
  end

  main : () -> Int needs Database
  main() = next()

  test "a second call keeps the counter" do
    expect next() == 1
    expect next() == 2
    expect counts_view.read(0) == Some(2)
    expect issued.read(2) == Some(true)
  end
end
~~~

Run `cork run Counter.crk` twice. Both runs print `1`. Each CLI run and each verification example gets a fresh in-memory simulated store. In `cork verify Counter.crk --all --fresh`, both calls **inside the same test** share state, so the second returns `2`.

## Give readers a view

Keys are `Int`. Each key holds a single `Int` (the default), `Bool` or `Text`. Model a multi-field item using separate tables as in the [to-do app](examples.md). A write inserts or replaces one value and returns `Unit`. A read returns `Some(value)` or `None` if absent. Reads, writes, migrations and transactions require `needs Database`.

Only the declaring module gets direct table access in checked code. This includes reads. A parent or sibling must also go through an exported API. Tables and views occur as receivers of direct operations. You cannot pass the table itself to a helper.

Declare the view **and** list it in the module header. With `import Counter`, a client can call `Counter.counts_view.read(0)`. The checker rejects writes through the view. Omitting `from counts` here selects the same table by removing `_view`. Without a name match the checker can infer a target if the module owns just one table. Use `from` to make the choice explicit.

## Choose a transaction boundary

Declare a nonempty list of distinct local tables. The block sees its staged writes and returns its final value. A normal return commits the changes together. An escaping typed failure, cancellation or defect calls for rollback. Handling an error inside the block can still allow a commit. A write outside a transaction takes effect immediately.

A transaction cannot span different owners. The block may access only the listed tables. Keep helpers free of service requirements and block parameters. Keep other services, provider state, outer blocks, provider bindings, parallel work, deadlines, delayed retries, nested transactions and migration calls outside. Test rollback as well as success. See [#23](https://github.com/CSTMR-AI/cork/issues/23) for cancellation and cleanup after an inline transaction defect.

## Apply migrations deliberately

Number migrations separately for each table, starting at 1 and increasing by one in source order. The same block restrictions apply, with access to the migrated table alone. Return `Unit` and handle all typed failures.

The owner calls `counts.migrate()` explicitly. Checking and building leave the store untouched. The call applies pending versions and their writes in one transaction. A stored version newer than the declarations raises a defect. The second call to `next` skips the seed. The migration and the subsequent `assign` transaction commit separately.

## Supply a database from JavaScript

Use a fresh directory for `Counter.crk`. Put this `package.json` beside it so Node treats the generated `.js` files as ES modules even inside a CommonJS project.

~~~json
{"type":"module"}
~~~

Run `cork build Counter.crk` there. Save this client as `count.mjs` alongside the source and run `node count.mjs`.

~~~js
import { start } from './out/Counter.js'
import { database, simulatedStore, unwrap } from './out/crk_runtime.js'

const store = simulatedStore()
const app = await start({ Database: database(store) })
try {
  console.log(unwrap(await app.next()), unwrap(await app.next()))
} finally {
  await app.stop()
}
~~~

Expect `1n 2n`. Cork integers arrive as JavaScript bigint values. Pass the same store to another application to continue counting. For a fresh store per start use `database()`. Neither option persists data across processes.

A persistent adapter passed to `database` must implement the [synchronous database contract](../lang/compiler/README.md#database-adapter), including atomic commit of rows and versions, and rollback after a failed commit. For a driver that returns promises, [supply an asynchronous adapter](#supply-an-asynchronous-adapter). Storage keys include the full module name, such as `Counter.counts`. Plan a data move before renaming an owner. Test against the real adapter with isolated data.

## Handle database failures

A database failure is a defect unless the table lists it. Import the errors from `DatabaseErrors` and add them after `fails`. Save this example as `Seats.crk`.

~~~crk
module Seats export (reserve, Busy, main)
  import DatabaseErrors (WriteConflict, DatabaseUnavailable, CommitUnknown)
  owns table seats : Int fails WriteConflict, DatabaseUnavailable, CommitUnknown
  transaction change(seats)
  error Busy

  reserve : Int -> Int needs Database fails Busy, DatabaseUnavailable, CommitUnknown
  reserve(show_id) = do
    result = attempt do
      transaction change do
        taken = match seats.read(show_id) do
          None -> 1
          Some(n) -> n + 1
        end
        seats.write(show_id, taken)
        taken
      end
    end
    match result do
      Ok(taken) -> taken
      Err(WriteConflict) -> fail Busy
      Err(problem) -> fail problem
    end
  end

  main : () -> Int needs Database fails Busy, DatabaseUnavailable, CommitUnknown
  main() = reserve(1)

  test "each reservation takes the next seat" do
    expect reserve(7) == 1
    expect reserve(7) == 2
  end
end
~~~

| Error | What happened | What to do |
| --- | --- | --- |
| `WriteConflict` | A competing transaction won. Nothing was written. | Run the whole transaction again. |
| `UniqueViolation(name)` | A write broke the named unique constraint. Nothing was written. | Report the duplicate. |
| `DatabaseUnavailable` | There was no connection, or it was lost before commit. Nothing was written. | Try later. |
| `CommitUnknown` | The connection was lost during commit. The change may or may not be stored. | Read the data before deciding. |

Handle these errors outside the transaction. A listed failure inside the block ends the transaction, even within `attempt` or `retry`. Cork never retries by itself. A `retry` around a transaction repeats it after **any** typed failure, including `CommitUnknown`, so handle that error first if the change must not happen twice.

The simulated store never raises these errors. To test a handler, supply [`asyncStore`](../lang/adapters/fake.mjs), which can block operations, go offline or lose a commit. You can also wrap an adapter and throw an `Error` whose `databaseFailure` field is `"conflict"`, `"unique"`, `"unavailable"` or `"unknown"`. The [adapter contract](../lang/compiler/README.md#database-adapter) has the details.

Run `cork build Seats.crk` in the directory with `package.json`. Install `@cstmr-ai/cork` there, save this as `faults.mjs` and run `node faults.mjs`.

~~~js
import { DatabaseError, asyncStore } from '@cstmr-ai/cork/lang/adapters/fake.mjs'
import { start } from './out/Seats.js'
import { asyncDatabase } from './out/crk_runtime.js'

async function reserve(store) {
  const app = await start({ Database: asyncDatabase(store) })
  try {
    const { tag, args } = await app.reserve(1n)
    console.log(tag, tag === 'Ok' ? args[0] : args[0].tag)
  } finally {
    await app.stop()
  }
}

const store = asyncStore({ size: 1 })
await reserve(store)
await reserve(asyncStore({ offline: true }))

// Lose the connection after the next commit has applied.
store.loseCommit({ applied: true })
await reserve(store)
await reserve(store)

// Hold a call in the middle of its transaction.
const unblock = store.block()
const held = reserve(store)
await store.blocked()
console.log(store.stats())
unblock()
await held

// Direct adapter calls reject with the DatabaseError that Cork turns into a failure.
store.unique('Seats.seats', 'one_count')
try {
  await store.write('Seats.seats', 2n, 4n, new AbortController().signal)
} catch (error) {
  console.log(error instanceof DatabaseError, error.databaseFailure, error.constraint)
}
~~~

It prints these lines. The third reservation was stored although its result was unknown, so the next one is `3`.

~~~text
Ok 1n
Err DatabaseUnavailable
Err CommitUnknown
Ok 3n
{ size: 1, active: 1, waiting: 0 }
Ok 4n
true unique one_count
~~~

## Supply an asynchronous adapter

Most database drivers return promises. Pass such an adapter to `asyncDatabase` from the generated runtime instead of `database`. The Cork source stays the same. See the [asynchronous contract](../lang/compiler/README.md#asynchronous-adapters), and use [`asyncStore`](../lang/adapters/fake.mjs) in tests.

**Operations can now interleave.** Other work can run between two operations outside a transaction. Put a read and the write that depends on it in the same transaction. Cancelling a call before commit rolls its transaction back.

## Use PostgreSQL

On `develop`, `pgStore` keeps Cork-managed tables in PostgreSQL 14 or later through the [pg](https://node-postgres.com) package. [`postgresStore`](#use-the-postgres-package) does the same through [postgres](https://github.com/porsager/postgres). They are tested with pg 8.23.1 and postgres 4.4.0 on PostgreSQL 17. Install one of them in your application. You create the pool, so Cork never sees your credentials.

This needs a PostgreSQL server and the `Counter` build above. Set `DATABASE_URL`, save this as `pg.mjs` and run `node pg.mjs`. `npm run test:postgres` runs both programs in this section.

~~~js
import pg from 'pg'
import { pgStore } from '@cstmr-ai/cork/lang/adapters/pg.mjs'
import { start } from './out/Counter.js'
import { asyncDatabase, unwrap } from './out/crk_runtime.js'

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 })
pool.on('error', error => console.error('Idle connection lost', error.code))

const store = pgStore(pool)
await store.setup()
const app = await start({ Database: asyncDatabase(store) })
try {
  console.log(unwrap(await app.next()))
} finally {
  await app.stop()
  await pool.end()
}
~~~

Each run prints the next number. `setup()` creates a `cork` schema with two tables and is safe to repeat. Run it at deployment with a role that may create a schema. The application role then needs only to read, insert and update those tables. Pass `{ schema: 'name' }` to choose another schema.

[Other work can run between operations](#supply-an-asynchronous-adapter) outside a transaction. Transactions are serializable. When two change the same rows, one commits and the other fails with a conflict. Cancelling a call before commit rolls its transaction back. Set `connectionTimeoutMillis` so that a full pool fails rather than waiting forever.

**A cancelled read can stay blocked on the server.** This concerns a read outside a transaction that waits for a table lock, for example during `ALTER TABLE`. Cancelling it drops the connection from the pool at once, but the server process may remain until the lock clears. It changes nothing. Writes and transactions ask the server to stop when the connection drops.

### Use the postgres package

Save this as `postgres.mjs`. It uses the same build and stored rows as `pg.mjs`, so you can change package later. After one run of `pg.mjs`, it prints `2n`.

~~~js
import postgres from 'postgres'
import { postgresStore } from '@cstmr-ai/cork/lang/adapters/postgres.mjs'
import { start } from './out/Counter.js'
import { asyncDatabase, unwrap } from './out/crk_runtime.js'

const sql = postgres(process.env.DATABASE_URL, { queue_timeout: 5, query_timeout: 30, onnotice: false })
const store = postgresStore(sql)
await store.setup()
const app = await start({ Database: asyncDatabase(store) })
try {
  console.log(unwrap(await app.next()))
} finally {
  await app.stop()
  await sql.end()
}
~~~

- **Set `queue_timeout`.** It is off by default, so a call waits for a free connection without limit.
- **Set `query_timeout`** to bound a statement when the server stops answering. A commit that runs out of time fails with `CommitUnknown`.
- **Keep `cancel_timeout` above 0.** The default is 5 seconds. If the server stops answering, a cancelled call returns after about a second and its connection closes after this time.

### Limit who can write

Cork checks ownership in Cork source only. Host code that holds the pool or the adapter can write to any table its database role can reach. Use PostgreSQL roles to restrict it.

See [§6.4](../lang/SPEC.md#64-owned-tables) and the [known limitations](guarantees.md).
