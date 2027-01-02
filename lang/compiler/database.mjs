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

function checkRow(value,row,key) {
  if (value !== undefined && typeof value !== {Int:'bigint',Bool:'boolean',Text:'string'}[row])
    throw new TypeError('database adapter expected '+row+' in '+key)
  return value
}

// A table lists the failures it handles. Turn a matching adapter error into
// that typed error. Leave every other error untouched, including one whose
// fields cannot be read. It keeps its identity and is a defect.
function databaseFailure(cause,failures) {
  if (!failures) return
  try {
    const kind = Error.isError(cause) ? cause.databaseFailure : undefined
    if (typeof kind !== 'string' || !Object.hasOwn(failures,kind)) return
    const args = kind === 'unique' ? [String(cause.constraint ?? '').toWellFormed()] : []
    return new Failure(tag(failures[kind],...args))
  } catch {}
}
// The first database error decides how a transaction with listed failures
// ends. Later requests repeat it without calling the adapter. The mark on a
// typed failure keeps every handler inside the block from catching it.
function endWith(scope,cause,failures) {
  const failure = databaseFailure(cause,failures), error = failure ?? cause
  if (scope?.failures) {
    scope.ended = error
    if (failure) failure.boundary = scope
  }
  return error
}
// Reads and writes pass the failures of their own table. Only begin and
// commit, which belong to no single table, pass those of the transaction.
function request(env,failures,operation) {
  const {scope} = env.database
  if (scope && Object.hasOwn(scope,'ended')) throw scope.ended
  try { return operation(storeFor(env)) }
  catch (cause) { throw endWith(scope,cause,failures) }
}

export function writeRow(env,key,id,value,failures) {
  return request(env,failures,store => completedWrite(store.write(key,id,value)))
}
export function readRow(env,key,row,id,failures) {
  // Check the row inside the request, so a wrong type also ends the transaction.
  const value = request(env,failures,store => checkRow(store.read(key,id),row,key))
  return value === undefined ? none : some(value)
}

// Transaction bodies retain their frame until the last call returns. A typed
// failure or a defect unwinds through here before any caller can handle it.
export function* transaction(env,keys,body,failures) {
  const adapter = request(env,failures,store => store.begin(keys))
  requireMethods(adapter,['rollback','commit','read','write','version','setVersion'])
  const scope = {failures}, inner = {...env,database:{adapter,scope}}
  try {
    const value = yield* body(inner)
    request(inner,failures,() => completedWrite(adapter.commit()))
    return value
  } catch (cause) {
    // Rollback can throw too, so report a defect before calling it.
    yield {op:'crash',error:cause}
    completedWrite(adapter.rollback())
    if (scope.failures && endsTransaction(cause)) delete cause.boundary
    throw cause
  }
}

export function* migrate(env,key,steps,failures) {
  return yield* transaction(env,[key],function* (scope) {
    const adapter = storeFor(scope)
    const version = request(scope,failures,() => adapter.version(key))
    if (!Number.isSafeInteger(version) || version < 0 || version > steps.length)
      throw new Error('unsupported migration version for '+key)
    for (let i = version; i < steps.length; i++) {
      yield* steps[i](scope)
      request(scope,failures,() => completedWrite(adapter.setVersion(key,i+1)))
    }
    return null
  },failures)
}
