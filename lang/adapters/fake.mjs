// An in-memory store behind the asynchronous contract, for tests without a
// server. Like a database, it has a bounded pool of connections.
export class DatabaseError extends Error {
  constructor(databaseFailure,message,fields) {
    super(message)
    this.name = 'DatabaseError'
    Object.assign(this,{databaseFailure},fields)
  }
}

export function asyncStore({size = 10} = {}) {
  if (!Number.isSafeInteger(size) || size < 1) throw new RangeError('pool size must be a positive safe integer')
  const tables = new Map(), waiting = []
  let active = 0, migrating = Promise.resolve()
  function table(key) {
    if (!tables.has(key)) tables.set(key,{rows:new Map(),version:0,revision:0})
    return tables.get(key)
  }
  function interrupted(promise,signal) {
    return new Promise((resolve,reject) => {
      const abort = () => reject(signal.reason)
      if (signal?.aborted) return abort()
      signal?.addEventListener('abort',abort,{once:true})
      promise.then(resolve,reject).finally(() => signal?.removeEventListener('abort',abort))
    })
  }
  async function acquire(signal) {
    await interrupted(Promise.resolve(),signal)
    if (active >= size) {
      const turn = {}
      const ready = new Promise(resolve => { turn.resolve = resolve })
      waiting.push(turn)
      try { await interrupted(ready,signal) }
      catch (error) {
        const index = waiting.indexOf(turn)
        // The slot may have been handed over just before the cancellation.
        if (index < 0) release()
        else waiting.splice(index,1)
        throw error
      }
    } else active++
  }
  function release() {
    const next = waiting.shift()
    if (next) next.resolve()
    else active--
  }
  async function pass(signal) {
    await interrupted(Promise.resolve(),signal)
  }
  async function single(signal,work) {
    await acquire(signal)
    try {
      await pass(signal)
      return work()
    } finally { release() }
  }

  async function begin(keys,{migration = false} = {},signal) {
    await acquire(signal)
    let unlock = () => {}
    try {
      if (migration) {
        const previous = migrating
        let done
        migrating = new Promise(resolve => { done = resolve })
        // A cancelled waiter must still pass the earlier migration's turn on.
        unlock = () => previous.then(done)
        await interrupted(previous,signal)
      }
    } catch (error) {
      unlock()
      release()
      throw error
    }
    const staged = new Map(keys.map(key => {
      const {rows,version,revision} = table(key)
      return [key,{rows:new Map(rows),version,revision}]
    }))
    let open = true
    function get(key) {
      if (!open) throw new Error('database transaction has ended')
      if (!staged.has(key)) throw new Error('table outside active transaction '+key)
      return staged.get(key)
    }
    function finish() {
      open = false
      unlock()
      release()
    }
    return {
      async read(key,id,signal) { await pass(signal); return get(key).rows.get(id) },
      async write(key,id,value,signal) {
        await pass(signal)
        get(key).rows.set(id,value)
      },
      async version(key,signal) { await pass(signal); return get(key).version },
      async setVersion(key,version,signal) { await pass(signal); get(key).version = version },
      async commit() {
        await null
        if (!open) throw new Error('database transaction has ended')
        for (const [key,value] of staged)
          if (table(key).revision !== value.revision) throw new DatabaseError('conflict','transaction conflict')
        for (const [key,value] of staged) tables.set(key,{...value,revision:value.revision+1})
        finish()
      },
      async rollback() {
        await null
        if (open) finish()
      }
    }
  }

  return {
    read:(key,id,signal) => single(signal,() => table(key).rows.get(id)),
    write:(key,id,value,signal) => single(signal,() => {
      const current = table(key)
      current.rows.set(id,value)
      current.revision++
    }),
    version:(key,signal) => single(signal,() => table(key).version),
    begin,
    stats:() => ({size,active,waiting:waiting.length})
  }
}
