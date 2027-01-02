// Run with npm run test:postgres against a disposable PostgreSQL. Each test
// has its own schema. A missing or unreachable database is a failure.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import { buildLedger, databaseConformance, intercept, loadLedger } from './conformance.mjs'
import { pgStore } from './pg.mjs'

const connectionString = process.env.CORK_POSTGRES_URL
if (!connectionString) throw new Error('set CORK_POSTGRES_URL to a disposable PostgreSQL database')
const admin = new pg.Pool({connectionString,max:4,connectionTimeoutMillis:5000})
let serverVersion
try { serverVersion = (await admin.query('SHOW server_version')).rows[0].server_version }
catch (error) { throw new Error('cannot reach PostgreSQL at CORK_POSTGRES_URL ('+(error.code ?? error.name)+')') }
console.log('PostgreSQL '+serverVersion)
test.after(() => admin.end())

const limit = {timeout:60000}
async function until(check,message) {
  const deadline = Date.now()+10000
  while (!await check()) {
    if (Date.now() > deadline) assert.fail(message)
    await new Promise(resolve => setTimeout(resolve,10))
  }
}

// Cut the connection when the client sends COMMIT, either before the server
// sees it or after the server has answered.
async function lossyProxy(applied) {
  const target = new URL(connectionString), sockets = new Set()
  const server = net.createServer(client => {
    const upstream = net.connect(Number(target.port || 5432),target.hostname)
    const cut = () => { client.destroy(); upstream.destroy() }
    let committing = false
    for (const socket of [client,upstream]) {
      sockets.add(socket)
      socket.on('error',cut).on('close',() => { sockets.delete(socket); cut() })
    }
    client.on('data',chunk => {
      if (chunk.includes('COMMIT\0')) {
        committing = true
        if (!applied) return cut()
      }
      upstream.write(chunk)
    })
    upstream.on('data',chunk => { if (committing) cut(); else client.write(chunk) })
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const url = new URL(connectionString)
  url.hostname = '127.0.0.1'
  url.port = String(server.address().port)
  return {url:url.href,async close() {
    for (const socket of sockets) socket.destroy()
    server.close()
    await once(server,'close')
  }}
}

async function openStore({max = 3} = {}) {
  const schema = 'cork_'+randomBytes(8).toString('hex')
  const closers = []
  function connect(options) {
    const pool = new pg.Pool({application_name:schema,max,...options})
    // An idle connection that drops emits here. The pool replaces it.
    pool.on('error',() => {})
    closers.push(() => pool.end())
    return Object.assign(pgStore(pool,{schema,connectionCheck:100}),{pool})
  }
  const adapter = connect({connectionString})
  await adapter.setup()
  return {
    adapter, schema, connect,
    async close() {
      await Promise.all(closers.map(close => close()))
      await admin.query('DROP SCHEMA "'+schema+'" CASCADE')
    },
    // Check both ends. The server must also have ended every transaction.
    async idle() {
      const {pool} = adapter
      await until(() => pool.totalCount === pool.idleCount && pool.waitingCount === 0,'the pool kept a connection')
      await until(async () => (await admin.query(
        "SELECT 1 FROM pg_stat_activity WHERE application_name = $1 AND state <> 'idle'",[schema])).rowCount === 0,
        'the server kept a transaction')
    },
    async occupy() {
      const clients = await Promise.all(Array.from({length:max},() => adapter.pool.connect()))
      return () => clients.forEach(client => client.release())
    },
    async block() {
      const client = await admin.connect()
      await client.query('BEGIN')
      await client.query('LOCK TABLE "'+schema+'".rows IN ACCESS EXCLUSIVE MODE')
      return async () => { await client.query('ROLLBACK'); client.release() }
    },
    blocked:() => until(async () => (await admin.query(
      "SELECT 1 FROM pg_stat_activity WHERE application_name = $1 AND wait_event_type = 'Lock'",[schema])).rowCount > 0,
      'no operation waited for the lock'),
    unique:(table,name) => admin.query('CREATE UNIQUE INDEX "'+name+'" ON "'+schema+'".rows (value) WHERE table_key = '+
      pg.escapeLiteral(table)),
    async unreachable() { return connect({host:'127.0.0.1',port:1}) },
    async losing(applied) {
      const proxy = await lossyProxy(applied)
      closers.push(proxy.close)
      return connect({connectionString:proxy.url})
    }
  }
}

databaseConformance(test,'PostgreSQL with pg',() => openStore(),{async:true})

async function ledger(t,options) {
  const dir = mkdtempSync(join(tmpdir(),'cork-postgres-'))
  t.after(() => rmSync(dir,{recursive:true,force:true}))
  buildLedger(dir)
  const store = await openStore(options)
  t.after(() => store.close())
  const {runtime,program} = await loadLedger(dir)
  return {dir,store,async start(adapter = store.adapter) {
    const app = await program.start({Database:runtime.asyncDatabase(adapter),Clock:runtime.real_clock})
    t.after(() => app.stop())
    return app
  }}
}
function worker(t,{dir,store},mode) {
  const {NODE_TEST_CONTEXT,...env} = process.env
  const child = fork(fileURLToPath(new URL('./postgres-worker.mjs',import.meta.url)),[dir,store.schema,mode],{execArgv:[],env})
  t.after(() => child.kill('SIGKILL'))
  const messages = [], waiting = []
  child.on('message',message => waiting.length ? waiting.shift().resolve(message) : messages.push(message))
  child.on('exit',code => waiting.splice(0).forEach(w => w.reject(new Error('worker exited with '+code))))
  return Object.assign(child,{next:() => messages.length ? Promise.resolve(messages.shift()) :
    new Promise((resolve,reject) => waiting.push({resolve,reject}))})
}

test('pg: conflicting transactions in two processes commit once',limit,async t => {
  const context = await ledger(t)
  const workers = [worker(t,context,'bump'),worker(t,context,'bump')]
  for (const child of workers) assert.equal(await child.next(),'read')
  for (const child of workers) child.send('go')
  const results = (await Promise.all(workers.map(child => child.next()))).map(({result}) => result).sort()
  assert.deepEqual(results,['{"tag":"Err","args":[{"tag":"WriteConflict","args":[]}]}','{"tag":"Ok","args":[1]}'])
  assert.deepEqual((await (await context.start()).get(1)).args[0].args,[1n])
  await context.store.idle()
})

test('pg: two processes that start the same migration run each version once',limit,async t => {
  const context = await ledger(t)
  const workers = [worker(t,context,'migrate'),worker(t,context,'migrate')]
  for (const child of workers) assert.equal(await child.next(),'version')
  for (const child of workers) child.send('go')
  const results = await Promise.all(workers.map(child => child.next()))
  assert.deepEqual(results.map(({result}) => JSON.parse(result).tag),['Ok','Ok'])
  assert.deepEqual(results.map(({versions}) => versions).sort(),[0,2])
  assert.deepEqual((await (await context.start()).get(0)).args[0].args,[11n])
})

test('pg: a process killed during a migration leaves no rows or version',limit,async t => {
  const context = await ledger(t)
  const child = worker(t,context,'interrupt')
  assert.equal(await child.next(),'write')
  child.kill('SIGKILL')
  const rows = name => admin.query('SELECT * FROM "'+context.store.schema+'".'+name)
  const app = await context.start()
  assert.equal((await rows('rows')).rowCount,0)
  assert.equal((await rows('versions')).rowCount,0)
  assert.equal((await app.setup()).tag,'Ok')
  assert.deepEqual((await app.get(0)).args[0].args,[11n])
})

test('pg: a transaction keeps one connection and sends values only as parameters',limit,async t => {
  const {store,start} = await ledger(t)
  const statements = []
  store.adapter.pool.on('acquire',client => {
    if (client.spied) return
    client.spied = true
    const query = client.query
    client.query = function (config,...rest) {
      statements.push({pid:client.processID,...config})
      return query.call(this,config,...rest)
    }
  })
  const app = await start()
  const text = "it's 987654321"
  assert.equal((await app.save(123456789,987654321,true,text)).tag,'Ok')
  assert.match(statements[0].text,/^BEGIN ISOLATION LEVEL SERIALIZABLE/)
  assert.equal(statements.at(-1).text,'COMMIT')
  assert.equal(statements.length,7)
  assert.equal(new Set(statements.map(s => s.pid)).size,1)
  for (const statement of statements) assert.doesNotMatch(statement.text,/123456789|987654321|Ledger|true/)
  assert.ok(statements.some(s => s.values?.includes(text)))
})

test('pg: losing the connection inside a transaction is a typed failure',limit,async t => {
  const {store,start} = await ledger(t)
  let drop = true
  const app = await start(intercept(store.adapter,{transaction:{async write(next) {
    await next()
    if (!drop) return
    drop = false
    await admin.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = $1 AND state = 'idle in transaction'",[store.schema])
    await new Promise(resolve => setTimeout(resolve,50))
  }}}))
  assert.deepEqual(await app.save(1,1,true,''),{tag:'Err',args:[{tag:'DatabaseUnavailable',args:[]}]})
  assert.equal((await app.get(1)).args[0].tag,'None')
  assert.equal((await app.bump(1)).tag,'Ok')
  await store.idle()
})

test('pg: other database errors are defects and release the connection',limit,async t => {
  const {store,start} = await ledger(t,{max:1})
  const app = await start()
  await assert.rejects(app.note(1,'a\0b'),{name:'CrkDefect',message:/U\+0000/})
  await admin.query('ALTER TABLE "'+store.schema+'".rows RENAME TO moved')
  for (const call of [() => app.get(1),() => app.put(1,1),() => app.bump(1)])
    await assert.rejects(call(),error => error.name === 'CrkDefect' && error.cause.code === '42P01')
  await admin.query('ALTER TABLE "'+store.schema+'".moved RENAME TO rows')
  assert.equal((await app.bump(1)).tag,'Ok')
  await store.idle()
})

test('pg: setup is safe to repeat and to run concurrently',limit,async t => {
  const {store,start} = await ledger(t)
  const app = await start()
  await app.put(1,1)
  await Promise.all([1,2,3].map(() => store.adapter.setup()))
  assert.deepEqual((await app.get(1)).args[0].args,[1n])
  assert.throws(() => pgStore(store.adapter.pool,{schema:'x"; DROP TABLE y'}),/schema name/)
  assert.throws(() => pgStore({}),/expects a pg.Pool/)
})
