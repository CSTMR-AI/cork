// Run with npm run test:postgres against a disposable PostgreSQL. Each test
// has its own schema. A missing or unreachable database is a failure.
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import net from 'node:net'
import pg from 'pg'
import { databaseConformance } from './conformance.mjs'
import { pgStore } from './pg.mjs'

const connectionString = process.env.CORK_POSTGRES_URL
if (!connectionString) throw new Error('set CORK_POSTGRES_URL to a disposable PostgreSQL database')
const admin = new pg.Pool({connectionString,max:4,connectionTimeoutMillis:5000})
let serverVersion
try { serverVersion = (await admin.query('SHOW server_version')).rows[0].server_version }
catch (error) { throw new Error('cannot reach PostgreSQL at CORK_POSTGRES_URL ('+(error.code ?? error.name)+')') }
console.log('PostgreSQL '+serverVersion)
test.after(() => admin.end())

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
