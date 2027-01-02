// PostgreSQL through the postgres package. Pass your own client, so the
// application chooses the version, credentials, TLS and limits.
import { abortable, postgresAdapter } from './postgres-store.mjs'

// Any other code without a SQLSTATE means the driver was misused or
// misconfigured. That is a defect, not an unavailable database.
const connectionCodes = new Set(['CONNECTION_CLOSED','CONNECTION_DESTROYED','CONNECTION_ENDED','CONNECT_TIMEOUT',
  'QUEUE_TIMEOUT','QUERY_TIMEOUT','CANCEL_UNANSWERED','PROTOCOL_ERROR',
  'ECONNREFUSED','ECONNRESET','ECONNABORTED','EPIPE','ETIMEDOUT','ENOTFOUND','EAI_AGAIN',
  'EHOSTUNREACH','EHOSTDOWN','ENETUNREACH','ENETDOWN','ENOENT'])

// The driver attaches the statement and its parameters to an error, and the
// server can quote a value. Build a new error from codes and names only.
function safe(error) {
  const code = typeof error?.code === 'string' ? error.code : undefined
  if (typeof error?.severity === 'string')
    // Class 42 messages name tables, columns and privileges, never values.
    return Object.assign(new Error(code?.startsWith('42') ? error.message : 'PostgreSQL error ('+code+')'),
      {name:'PostgresError',severity:error.severity,code,constraint:error.constraint_name})
  const message = 'postgres driver error'+(code ? ' ('+code+')' : '')
  // The shared code reports a TypeError unchanged, as a defect.
  return Object.assign(connectionCodes.has(code) ? new Error(message) : new TypeError(message),{code})
}

async function acquire(sql,signal) {
  const reserved = await abortable(sql.reserve().signal(signal),signal,late => late.release()).catch(error => {
    throw signal?.aborted ? error : safe(error)
  })
  let held = true
  // The driver finishes or cancels the current statement first. It closes a
  // connection that still has an open transaction instead of reusing it.
  function free() {
    if (held) reserved.release()
    held = false
  }
  return {
    async query(text,values,signal) {
      if (!held) throw new Error('connection released')
      signal?.throwIfAborted()
      // ROLLBACK waits for a statement that is being cancelled. Limit it, so
      // that a server which stops answering does not hold up the caller.
      const limit = text === 'ROLLBACK' ? AbortSignal.timeout(1000) : signal
      try {
        const result = await abortable(reserved.unsafe(text,values).values().transform(false).parsers(() => null).signal(limit),limit,() => {})
        const last = result.command === undefined ? result.at(-1) : result
        return {rows:[...last],command:last.command}
      } catch (error) { throw limit?.aborted ? limit.reason : safe(error) }
    },
    release:free,
    discard:free
  }
}

export function postgresStore(sql,options) {
  if (typeof sql !== 'function' || typeof sql.reserve !== 'function')
    throw new TypeError('postgresStore expects the client that postgres() returns')
  // Without this limit a silent server would keep a cancelled connection.
  if (!(sql.options?.cancel_timeout > 0)) throw new TypeError('postgresStore requires a cancel_timeout above 0')
  return postgresAdapter(signal => acquire(sql,signal),options)
}
