// SQL, transactions and failure mapping shared by every PostgreSQL driver.
// A driver supplies acquire(signal), which resolves to one dedicated connection:
//   query(text, values, signal)  resolve to { rows, command } with rows as arrays
//                                of text, and settle promptly when aborted
//   release()                    return the connection, or drop it if unusable
//   discard()                    drop the connection
// Only the validated schema name is ever placed in SQL text.
export class DatabaseError extends Error {
  constructor(databaseFailure,message,fields) {
    super(message)
    this.name = 'DatabaseError'
    Object.assign(this,{databaseFailure},fields)
  }
}

// Wait without holding up cancellation. A value that arrives late goes to drop.
export function abortable(promise,signal,drop) {
  return new Promise((resolve,reject) => {
    const abort = () => reject(signal.reason)
    if (signal?.aborted) abort()
    else signal?.addEventListener('abort',abort,{once:true})
    promise.then(value => signal?.aborted ? drop(value) : resolve(value),reject)
      .finally(() => signal?.removeEventListener('abort',abort))
  })
}

// Node and PostgreSQL both put strings in code. EPIPE also looks like a
// SQLSTATE, so require the severity that only a server error has.
const sqlstate = error => typeof error?.severity === 'string' && /^[0-9A-Z]{5}$/.test(error.code) ? error.code : null

// The server's detail text can quote row values. Keep only codes and names.
function classify(error,lost) {
  const state = sqlstate(error)
  if (state === '40001' || state === '40P01')
    return new DatabaseError('conflict','transaction conflict ('+state+')',{code:state})
  if (state === '23505')
    return new DatabaseError('unique','unique constraint violation (23505)',{code:state,constraint:error.constraint ?? error.constraint_name ?? ''})
  // Without a SQLSTATE the connection failed, unless this code is at fault.
  if (state ? /^(08|53|57P|25P03)/.test(state) : error instanceof Error && !(error instanceof TypeError || error instanceof RangeError)) {
    const code = state ?? (typeof error.code === 'string' ? error.code : undefined)
    return new DatabaseError(lost,(lost === 'unknown' ? 'connection lost during commit' : 'database unavailable')+
      (code ? ' ('+code+')' : ''),{code})
  }
  return error
}

const kinds = {bigint:'int',boolean:'bool',string:'text'}
function encode(value) {
  const kind = kinds[typeof value]
  if (!kind) throw new TypeError('expected an Int, Bool or Text value')
  const text = String(value)
  if (text.includes('\0')) throw new TypeError('PostgreSQL text cannot contain U+0000')
  return [kind,text]
}
function decode([kind,text]) {
  return kind === 'int' ? BigInt(text) : kind === 'bool' ? text === 'true' : text
}

export function postgresAdapter(acquire,{schema = 'cork',connectionCheck = 1000} = {}) {
  if (typeof schema !== 'string' || !/^[A-Za-z_][A-Za-z0-9_$]{0,62}$/.test(schema))
    throw new TypeError('expected a schema name of 1 to 63 ASCII letters, digits, _ or $')
  if (!Number.isInteger(connectionCheck) || connectionCheck < 0 || connectionCheck > 2147483647)
    throw new TypeError('expected connectionCheck in milliseconds')
  const space = '"'+schema+'"', rows = space+'.rows', versions = space+'.versions'
  // Ask the server to notice a dropped connection during a blocked statement.
  // Otherwise a cancelled transaction could keep its locks until it unblocks.
  const check = connectionCheck ? '; SET LOCAL client_connection_check_interval = '+connectionCheck : ''

  async function open(signal) {
    try { return await acquire(signal) }
    catch (error) { throw signal?.aborted ? error : classify(error,'unavailable') }
  }
  function operations(send) {
    return {
      async read(table,id,signal) {
        const {rows:[row]} = await send('SELECT kind, value FROM '+rows+' WHERE table_key = $1 AND id = $2::numeric',
          [table,String(id)],signal)
        return row && decode(row)
      },
      async write(table,id,value,signal) {
        await send('INSERT INTO '+rows+' (table_key, id, kind, value) VALUES ($1, $2::numeric, $3, $4) '+
          'ON CONFLICT (table_key, id) DO UPDATE SET kind = excluded.kind, value = excluded.value',
          [table,String(id),...encode(value)],signal)
      },
      async version(table,signal) {
        const {rows:[row]} = await send('SELECT version::text FROM '+versions+' WHERE table_key = $1',[table],signal)
        return row ? Number(row[0]) : 0
      },
      async setVersion(table,version,signal) {
        await send('INSERT INTO '+versions+' (table_key, version) VALUES ($1, $2::integer) '+
          'ON CONFLICT (table_key) DO UPDATE SET version = excluded.version',[table,String(version)],signal)
      }
    }
  }

  async function transaction(start,signal) {
    const connection = await open(signal)
    let ended = false
    async function send(text,values,signal,lost = 'unavailable') {
      if (ended) throw new Error('database transaction has ended')
      try { return await connection.query(text,values,signal) }
      catch (error) { throw signal?.aborted ? error : classify(error,lost) }
    }
    async function rollback() {
      if (ended) return
      ended = true
      // A server that lost the connection discards the transaction itself.
      try { await connection.query('ROLLBACK',[]) }
      catch { return connection.discard() }
      connection.release()
    }
    async function commit() {
      const {command} = await send('COMMIT',[],undefined,'unknown')
      // PostgreSQL answers COMMIT with ROLLBACK if a statement had failed.
      if (command !== 'COMMIT') throw new Error('database rolled back the transaction at commit')
      ended = true
      connection.release()
    }
    try { await send(start,[],signal) }
    catch (error) { await rollback(); throw error }
    return {...operations(send),commit,rollback}
  }

  // Reads outside a transaction are one statement on one connection.
  const {read,version} = operations(async (text,values,signal) => {
    const connection = await open(signal)
    try { return await connection.query(text,values,signal) }
    catch (error) { throw signal?.aborted ? error : classify(error,'unavailable') }
    finally { connection.release() }
  })
  return {
    read, version,
    // A short transaction means cancellation before commit leaves no write.
    async write(table,id,value,signal) {
      const single = await transaction('BEGIN ISOLATION LEVEL READ COMMITTED'+check,signal)
      try {
        await single.write(table,id,value,signal)
        signal?.throwIfAborted()
        await single.commit()
      } catch (error) { await single.rollback(); throw error }
    },
    begin(tables,{migration},signal) {
      // LOCK runs before the first query, so the snapshot taken after it
      // includes every migration that committed while this one waited.
      return transaction('BEGIN ISOLATION LEVEL SERIALIZABLE'+check+
        (migration ? '; LOCK TABLE '+versions+' IN SHARE ROW EXCLUSIVE MODE' : ''),signal)
    },
    // Create the storage. Run it at deployment with a role that may create it.
    async setup(signal) {
      const work = await transaction('BEGIN ISOLATION LEVEL READ COMMITTED; '+
        "SELECT pg_advisory_xact_lock(hashtext('cork setup')); "+
        'CREATE SCHEMA IF NOT EXISTS '+space+'; '+
        'CREATE TABLE IF NOT EXISTS '+rows+' (table_key text NOT NULL, id numeric NOT NULL, '+
        "kind text NOT NULL CHECK (kind IN ('int', 'bool', 'text')), value text NOT NULL, PRIMARY KEY (table_key, id)); "+
        'CREATE TABLE IF NOT EXISTS '+versions+' (table_key text PRIMARY KEY, version integer NOT NULL CHECK (version >= 0))',signal)
      try { await work.commit() }
      catch (error) { await work.rollback(); throw error }
    }
  }
}
