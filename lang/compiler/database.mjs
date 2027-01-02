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
    // Older browsers lack Error.isError. There only this realm's errors match.
    const kind = (Error.isError?.(cause) ?? cause instanceof Error) ? cause.databaseFailure : undefined
    if (typeof kind !== 'string' || !Object.hasOwn(failures,kind)) return
    const args = kind === 'unique' ? [String(cause.constraint ?? '').toWellFormed()] : []
    return new Failure(tag(failures[kind],...args))
  } catch {}
}
// The first database error decides how a transaction ends, except that a
// synchronous one without listed failures keeps calling its adapter. Later
// requests repeat the error without calling the adapter. The mark on a typed
// failure keeps every handler inside the block from catching it.
function endWith(scope,cause,failures) {
  const failure = databaseFailure(cause,failures), error = failure ?? cause
  if (scope?.ends) {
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

// Suspend until the adapter settles. An adapter that forgets its promise
// could otherwise report an unfinished commit as complete.
function settle(target,method,inputs) {
  // Once sent, a commit or rollback cannot be abandoned, so it gets no signal.
  const ending = method === 'commit' || method === 'rollback'
  return {op:'foreign',inputs,failure:cause => cause,fn:(...args) => new Promise((resolve,reject) => {
    // A throw here rejects too, so cancellation outranks both in the same way.
    const result = Reflect.apply(target[method],target,ending ? [] : args)
    // then() accepts a native promise from any realm and nothing else.
    try { Promise.prototype.then.call(result,resolve,reject) }
    catch { throw new TypeError('asynchronous database adapter must return a Promise from '+method) }
  })}
}
// The adapter may have dropped the connection after any error or cancellation.
// Unlike a synchronous transaction, nothing in the block can use it again.
function* wait(env,failures,method,inputs,check = value => value) {
  const {adapter:{adapter},scope} = env.database
  if (scope && Object.hasOwn(scope,'ended')) throw scope.ended
  try { return check(yield settle(adapter,method,inputs)) }
  catch (cause) { throw endWith(scope,cause,failures) }
}
const resolvedWrite = method => result => {
  if (result !== undefined) throw new TypeError('asynchronous database adapter must resolve to undefined from '+method)
}
const asynchronous = env => storeFor(env) instanceof AsyncStore

export function* writeRow(env,key,id,value,failures) {
  if (!asynchronous(env)) return request(env,failures,store => completedWrite(store.write(key,id,value)))
  yield* wait(env,failures,'write',[key,id,value],resolvedWrite('write'))
  return null
}
export function* readRow(env,key,row,id,failures) {
  // Check the row inside the request, so a wrong type also ends the transaction.
  const checked = value => checkRow(value,row,key)
  const value = asynchronous(env) ? yield* wait(env,failures,'read',[key,id],checked) :
    request(env,failures,store => checked(store.read(key,id)))
  return value === undefined ? none : some(value)
}

// Transaction bodies retain their frame until the last call returns. A typed
// failure or a defect unwinds through here before any caller can handle it.
export function* transaction(env,keys,body,failures) {
  if (asynchronous(env)) return yield* asyncTransaction(env,keys,body,failures,false)
  const adapter = request(env,failures,store => store.begin(keys))
  requireMethods(adapter,['rollback','commit','read','write','version','setVersion'])
  const scope = {ends:!!failures}, inner = {...env,database:{adapter,scope}}
  try {
    const value = yield* body(inner)
    request(inner,failures,() => completedWrite(adapter.commit()))
    return value
  } catch (cause) {
    // Rollback can throw too, so report a defect before calling it.
    yield {op:'crash',error:cause}
    completedWrite(adapter.rollback())
    if (scope.ends && endsTransaction(cause)) delete cause.boundary
    throw cause
  }
}

// A cancelled begin can still deliver a transaction. Keep it in this frame,
// where the handler always rolls back whatever was opened and not committed.
function* asyncTransaction(env,keys,body,failures,migration) {
  const {adapter} = storeFor(env), scope = {ends:true}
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
    if (endsTransaction(cause)) delete cause.boundary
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
        yield* wait(scope,failures,'setVersion',[key,i+1],resolvedWrite('setVersion'))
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
