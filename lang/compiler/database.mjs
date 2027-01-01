// This fragment shares the generated runtime's provider registry. A supplied
// adapter can span applications. The default belongs to one start or test.
const databaseKey = Symbol('Database')
function requireMethods(adapter,methods) {
  for (const name of methods) if (typeof adapter?.[name] !== 'function')
    throw new TypeError('database adapter requires '+name)
}

export function database(adapter) {
  if (adapter !== undefined) requireMethods(adapter,['read','write','begin'])
  return provider('Database',[],function* (env) {
    env.providers.set(databaseKey,adapter ?? simulatedStore())
  })
}

export function simulatedStore() {
  const tables = new Map()
  function table(key) {
    if (!tables.has(key)) tables.set(key,{rows:new Map(),version:0,revision:0})
    return tables.get(key)
  }
  return {
    read:(key,id) => table(key).rows.get(id),
    write(key,id,value) {
      const current = table(key)
      current.rows.set(id,value)
      current.revision++
    },
    begin(keys) {
      // Copy only the declared tables. No changes are visible until commit.
      const staged = new Map(keys.map(key => {
        const {rows,version,revision} = table(key)
        return [key,{rows:new Map(rows),version,revision}]
      }))
      function get(key) {
        if (!staged.has(key)) throw new Error('table outside active transaction '+key)
        return staged.get(key)
      }
      return {
        read:(key,id) => get(key).rows.get(id),
        write(key,id,value) { get(key).rows.set(id,value) },
        version:key => get(key).version,
        setVersion(key,n) { get(key).version = n },
        commit() {
          for (const [key,value] of staged)
            if (table(key).revision !== value.revision) throw new Error('transaction conflict on '+key)
          for (const [key,value] of staged) tables.set(key,{...value,revision:value.revision+1})
          staged.clear()
        },
        rollback() { staged.clear() }
      }
    }
  }
}

function storeFor(env) {
  return env.database.adapter ??= simulatedStore()
}
function completedWrite(result) {
  if (result !== undefined) throw new TypeError('database adapter must complete synchronously and return undefined')
  return null
}
export function writeRow(env,key,id,value) {
  return completedWrite(storeFor(env).write(key,id,value))
}
export function readRow(env,key,row,id) {
  const value = storeFor(env).read(key,id)
  if (value === undefined) return none
  if (typeof value !== {Int:'bigint',Bool:'boolean',Text:'string'}[row])
    throw new TypeError('database adapter expected '+row+' in '+key)
  return some(value)
}

// Transaction bodies retain their frame until the last call returns. A typed
// failure or a defect unwinds through here before any caller can handle it.
export function* transaction(env,keys,body) {
  const adapter = storeFor(env).begin(keys)
  requireMethods(adapter,['rollback','commit','read','write','version','setVersion'])
  try {
    const value = yield* body({...env,database:{adapter}})
    completedWrite(adapter.commit())
    return value
  } catch (cause) {
    completedWrite(adapter.rollback())
    throw cause
  }
}

export function* migrate(env,key,steps) {
  return yield* transaction(env,[key],function* (scope) {
    const adapter = storeFor(scope)
    const version = adapter.version(key)
    if (!Number.isSafeInteger(version) || version < 0 || version > steps.length)
      throw new Error('unsupported migration version for '+key)
    for (let i = version; i < steps.length; i++) {
      yield* steps[i](scope)
      completedWrite(adapter.setVersion(key,i+1))
    }
    return null
  })
}
