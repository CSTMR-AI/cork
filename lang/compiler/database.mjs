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

// An asynchronous adapter is a separate, opt-in contract. Its operations are
// waits, so they can be cancelled and other work can run while they settle.
class AsyncStore {
  constructor(adapter) { this.adapter = adapter }
}

export function asyncDatabase(adapter) {
  requireMethods(adapter,['read','write','version','begin'])
  return provider('Database',[],function* (env) {
    env.providers.set(databaseKey,new AsyncStore(adapter))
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

// A table lists the failures it handles. Turn a matching adapter error into
// that typed error. Every other error keeps its identity and is a defect.
function databaseFailure(cause,failures) {
  const kind = cause instanceof Error ? cause.databaseFailure : undefined
  if (typeof kind !== 'string' || !failures || !Object.hasOwn(failures,kind)) return cause
  const args = kind === 'unique' ? [String(cause.constraint ?? '').toWellFormed()] : []
  return new Failure(tag(failures[kind],...args))
}
// A failed transaction cannot continue. Mark its failure so that no handler
// inside the block catches it, and repeat it without calling the adapter.
function request(env,failures,operation) {
  const {scope} = env.database
  if (scope?.ended) throw scope.ended
  try { return operation(storeFor(env)) }
  catch (cause) {
    const error = databaseFailure(cause,scope ? scope.failures : failures)
    if (scope && error instanceof Failure) {
      error.boundary = scope
      scope.ended = error
    }
    throw error
  }
}

// Suspend until the adapter settles. An adapter that forgets its promise
// could otherwise report an unfinished commit as complete.
function settle(target,method,inputs) {
  return {op:'foreign',inputs,failure:cause => cause,fn:(...args) => {
    const result = Reflect.apply(target[method],target,args)
    if (!(result instanceof Promise))
      throw new TypeError('asynchronous database adapter must return a Promise from '+method)
    return result
  }}
}
// The adapter may have dropped the connection after any error or cancellation.
// Unlike a synchronous transaction, nothing in the block can use it again.
function* wait(env,failures,method,inputs) {
  const {adapter:{adapter},scope} = env.database
  if (scope && Object.hasOwn(scope,'ended')) throw scope.ended
  try { return yield settle(adapter,method,inputs) }
  catch (cause) {
    const error = cause instanceof Cancelled ? cause : databaseFailure(cause,scope ? scope.failures : failures)
    if (scope) {
      if (error instanceof Failure) error.boundary = scope
      scope.ended = error
    }
    throw error
  }
}
const asynchronous = env => storeFor(env) instanceof AsyncStore

export function* writeRow(env,key,id,value,failures) {
  if (!asynchronous(env)) return request(env,failures,store => completedWrite(store.write(key,id,value)))
  yield* wait(env,failures,'write',[key,id,value])
  return null
}
export function* readRow(env,key,row,id,failures) {
  const value = asynchronous(env) ? yield* wait(env,failures,'read',[key,id]) :
    request(env,failures,store => store.read(key,id))
  if (value === undefined) return none
  if (typeof value !== {Int:'bigint',Bool:'boolean',Text:'string'}[row])
    throw new TypeError('database adapter expected '+row+' in '+key)
  return some(value)
}

// Transaction bodies retain their frame until the last call returns. A typed
// failure or a defect unwinds through here before any caller can handle it.
export function* transaction(env,keys,body,failures) {
  if (asynchronous(env)) return yield* asyncTransaction(env,keys,body,failures,false)
  const adapter = request(env,failures,store => store.begin(keys))
  requireMethods(adapter,['rollback','commit','read','write','version','setVersion'])
  const scope = {failures}, inner = {...env,database:{adapter,scope}}
  try {
    const value = yield* body(inner)
    request(inner,failures,() => completedWrite(adapter.commit()))
    return value
  } catch (cause) {
    completedWrite(adapter.rollback())
    if (cause instanceof Failure && cause.boundary === scope) delete cause.boundary
    throw cause
  }
}

// A cancelled begin can still deliver a transaction. Keep it in this frame,
// where the handler always rolls back whatever was opened and not committed.
function* asyncTransaction(env,keys,body,failures,migration) {
  const {adapter} = storeFor(env), scope = {failures}
  let open = null
  const inner = target => ({...env,database:{adapter:new AsyncStore(target),scope}})
  const opening = inner({async begin(...args) {
    const transaction = await settle(adapter,'begin',[]).fn(...args)
    requireMethods(transaction,['rollback'])
    open = transaction
    requireMethods(transaction,['commit','read','write','version','setVersion'])
  }})
  try {
    yield* wait(opening,failures,'begin',[keys,{migration}])
    const active = inner(open)
    const value = yield* body(active)
    yield {op:'checkpoint'}
    // Once sent, a commit must be observed. Hold any cancellation until then.
    yield {op:'mask',delta:1}
    try { yield* wait(active,failures,'commit',[]) }
    finally { yield {op:'mask',delta:-1} }
    open = null
    return value
  } catch (cause) {
    yield {op:'crash',error:cause}
    if (open) {
      yield {op:'mask',delta:1}
      try { yield settle(open,'rollback',[]) }
      catch (problem) { throw new AggregateError([cause,problem],'database rollback failed') }
      finally { yield {op:'mask',delta:-1} }
    }
    if (cause instanceof Failure && cause.boundary === scope) delete cause.boundary
    throw cause
  }
}

function checkVersion(version,steps,key) {
  if (!Number.isSafeInteger(version) || version < 0 || version > steps.length)
    throw new Error('unsupported migration version for '+key)
  return version
}
export function* migrate(env,key,steps,failures) {
  if (asynchronous(env)) {
    // Programs migrate on every start or call. Only open the exclusive
    // migration transaction when a version is pending, then check again.
    const current = function* (env) { return checkVersion(yield* wait(env,failures,'version',[key]),steps,key) }
    if ((yield* current(env)) === steps.length) return null
    return yield* asyncTransaction(env,[key],function* (scope) {
      for (let i = yield* current(scope); i < steps.length; i++) {
        yield* steps[i](scope)
        yield* wait(scope,failures,'setVersion',[key,i+1])
      }
      return null
    },failures,true)
  }
  return yield* transaction(env,[key],function* (scope) {
    const adapter = storeFor(scope)
    const version = checkVersion(request(scope,failures,() => adapter.version(key)),steps,key)
    for (let i = version; i < steps.length; i++) {
      yield* steps[i](scope)
      request(scope,failures,() => completedWrite(adapter.setVersion(key,i+1)))
    }
    return null
  },failures)
}
