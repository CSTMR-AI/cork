// PostgreSQL through the pg package. Pass your own pg.Pool, so the
// application chooses the version, credentials, TLS and limits.
import { abortable, postgresAdapter } from './postgres-store.mjs'

async function acquire(pool,signal) {
  const client = await abortable(pool.connect(),signal,late => late.release())
  if (client.pipeline) {
    client.release()
    throw new TypeError('pgStore requires a pool without pipeline mode')
  }
  let held = true
  // pg emits an error event when a checked-out connection drops. The next
  // query reports it. Without a listener the event would end the process.
  const ignore = () => {}
  client.on('error',ignore)
  function free(destroy) {
    if (!held) return
    held = false
    client.release(destroy)
    client.removeListener('error',ignore)
  }
  const discard = () => free(true)
  return {
    async query(text,values,signal) {
      if (!held) throw new Error('connection released')
      signal?.throwIfAborted()
      // Dropping the connection settles the query and rolls back its work.
      // A cancel request could arrive late and stop somebody else's query.
      signal?.addEventListener('abort',discard,{once:true})
      try {
        const result = await client.query(values.length ? {text,values,rowMode:'array'} : {text,rowMode:'array'})
        const {rows,command} = Array.isArray(result) ? result.at(-1) : result
        return {rows,command}
      } finally { signal?.removeEventListener('abort',discard) }
    },
    release:() => free(false),
    discard
  }
}

export function pgStore(pool,options) {
  if (typeof pool?.connect !== 'function') throw new TypeError('pgStore expects a pg.Pool')
  return postgresAdapter(signal => acquire(pool,signal),options)
}
