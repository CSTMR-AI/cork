// Run with npm run test:postgres against a disposable PostgreSQL. Each test
// has its own schema. A missing or unreachable database is a failure.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fork, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { inspect } from 'node:util'
import MarkdownIt from 'markdown-it'
import pg from 'pg'
import { buildLedger, databaseConformance, intercept, loadLedger } from './conformance.mjs'
import { drivers } from './postgres-drivers.mjs'

const connectionString = process.env.CORK_POSTGRES_URL
if (!connectionString) throw new Error('set CORK_POSTGRES_URL to a disposable PostgreSQL database')
const admin = new pg.Pool({connectionString,max:4,connectionTimeoutMillis:5000})
let serverVersion
try { serverVersion = (await admin.query('SHOW server_version')).rows[0].server_version }
catch (error) { throw new Error('cannot reach PostgreSQL at CORK_POSTGRES_URL ('+(error.code ?? error.name)+')') }
console.log('PostgreSQL '+serverVersion)
test.after(() => admin.end())

const limit = {timeout:60000}
const each = (title,run) => {
  for (const [name,driver] of Object.entries(drivers)) test(name+': '+title,limit,t => run(t,driver))
}
async function until(check,message) {
  const deadline = Date.now()+10000
  while (!await check()) {
    if (Date.now() > deadline) assert.fail(message)
    await new Promise(resolve => setTimeout(resolve,10))
  }
}

// Stand between the client and the server. Cut the connection when the client
// sends COMMIT, before the server sees it or after the server has answered.
// Or stop passing anything on, like a server that no longer answers.
async function proxy(applied) {
  const target = new URL(connectionString), sockets = new Set()
  let silent = false
  const server = net.createServer(client => {
    const upstream = net.connect(Number(target.port || 5432),target.hostname)
    const cut = () => { client.destroy(); upstream.destroy() }
    let committing = false
    for (const socket of [client,upstream]) {
      sockets.add(socket)
      socket.on('error',cut).on('close',() => { sockets.delete(socket); cut() })
    }
    client.on('data',chunk => {
      if (silent) return
      if (applied !== undefined && chunk.includes('COMMIT\0')) {
        committing = true
        if (!applied) return cut()
      }
      upstream.write(chunk)
    })
    upstream.on('data',chunk => { if (committing) cut(); else if (!silent) client.write(chunk) })
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const url = new URL(connectionString)
  url.hostname = '127.0.0.1'
  url.port = String(server.address().port)
  return {url:url.href,silence:on => { silent = on },async close() {
    for (const socket of sockets) socket.destroy()
    server.close()
    await once(server,'close')
  }}
}

async function openStore(driver,{max = 3,...settings} = {}) {
  const schema = 'cork_'+randomBytes(8).toString('hex')
  const closers = []
  function connect(url,options) {
    const client = driver.open(url,{name:schema,max,...settings,...options})
    closers.push(client.end)
    return Object.assign(client.store({schema,connectionCheck:100}),{client})
  }
  const adapter = connect(connectionString)
  await adapter.setup()
  return {
    adapter, schema, connect,
    async close() {
      await Promise.all(closers.map(close => close()))
      await admin.query('DROP SCHEMA "'+schema+'" CASCADE')
    },
    // Check both ends. The server must also have ended every transaction.
    async idle() {
      await until(adapter.client.idle,'the pool kept a connection')
      await until(async () => (await admin.query(
        "SELECT 1 FROM pg_stat_activity WHERE application_name = $1 AND state <> 'idle'",[schema])).rowCount === 0,
        'the server kept a transaction')
    },
    async occupy() {
      const held = await Promise.all(Array.from({length:max},adapter.client.hold))
      return () => held.forEach(release => release())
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
    async unreachable() { return connect('postgres://nobody:hidden-password@127.0.0.1:1/none') },
    async losing(applied) {
      const link = await proxy(applied)
      closers.push(link.close)
      return connect(link.url)
    }
  }
}

for (const [name,driver] of Object.entries(drivers))
  databaseConformance(test,'PostgreSQL with '+name,() => openStore(driver),{async:true})

async function ledger(t,driver,options) {
  const dir = mkdtempSync(join(tmpdir(),'cork-postgres-'))
  t.after(() => rmSync(dir,{recursive:true,force:true}))
  buildLedger(dir)
  const store = await openStore(driver,options)
  t.after(() => store.close())
  const {runtime,program} = await loadLedger(dir)
  return {dir,store,async start(adapter = store.adapter) {
    const app = await program.start({Database:runtime.asyncDatabase(adapter),Clock:runtime.real_clock})
    t.after(() => app.stop())
    return app
  }}
}
function worker(t,{dir,store},mode,driver) {
  const {NODE_TEST_CONTEXT,...env} = process.env
  const child = fork(fileURLToPath(new URL('./postgres-worker.mjs',import.meta.url)),[dir,store.schema,mode,Object.keys(drivers).find(name => drivers[name] === driver)],{execArgv:[],env})
  t.after(() => child.kill('SIGKILL'))
  const messages = [], waiting = []
  child.on('message',message => waiting.length ? waiting.shift().resolve(message) : messages.push(message))
  child.on('exit',code => waiting.splice(0).forEach(w => w.reject(new Error('worker exited with '+code))))
  return Object.assign(child,{next:() => messages.length ? Promise.resolve(messages.shift()) :
    new Promise((resolve,reject) => waiting.push({resolve,reject}))})
}

const {pg:first,postgres:second} = drivers
for (const [name,...pair] of [['pg',first,first],['postgres',second,second],['pg and postgres',first,second]])
test(name+': conflicting transactions in two processes commit once',limit,async t => {
  const context = await ledger(t,pair[0])
  const workers = pair.map(driver => worker(t,context,'bump',driver))
  for (const child of workers) assert.equal(await child.next(),'read')
  for (const child of workers) child.send('go')
  const results = (await Promise.all(workers.map(child => child.next()))).map(({result}) => result).sort()
  assert.deepEqual(results,['{"tag":"Err","args":[{"tag":"WriteConflict","args":[]}]}','{"tag":"Ok","args":[1]}'])
  assert.deepEqual((await (await context.start()).get(1)).args[0].args,[1n])
  await context.store.idle()
})

each('two processes that start the same migration run each version once',async (t,driver) => {
  const context = await ledger(t,driver)
  const workers = [worker(t,context,'migrate',driver),worker(t,context,'migrate',driver)]
  for (const child of workers) assert.equal(await child.next(),'version')
  for (const child of workers) child.send('go')
  const results = await Promise.all(workers.map(child => child.next()))
  assert.deepEqual(results.map(({result}) => JSON.parse(result).tag),['Ok','Ok'])
  assert.deepEqual(results.map(({versions}) => versions).sort(),[0,2])
  assert.deepEqual((await (await context.start()).get(0)).args[0].args,[11n])
})

each('a process killed during a migration leaves no rows or version',async (t,driver) => {
  const context = await ledger(t,driver)
  const child = worker(t,context,'interrupt',driver)
  assert.equal(await child.next(),'write')
  child.kill('SIGKILL')
  const rows = name => admin.query('SELECT * FROM "'+context.store.schema+'".'+name)
  const app = await context.start()
  assert.equal((await rows('rows')).rowCount,0)
  assert.equal((await rows('versions')).rowCount,0)
  assert.equal((await app.setup()).tag,'Ok')
  assert.deepEqual((await app.get(0)).args[0].args,[11n])
})

each('a transaction keeps one connection and sends values only as parameters',async (t,driver) => {
  const {store,start} = await ledger(t,driver)
  const statements = []
  store.adapter.client.spy(statement => statements.push(statement))
  const app = await start()
  const text = "it's 987654321"
  assert.equal((await app.save(123456789,987654321,true,text)).tag,'Ok')
  assert.match(statements[0].text,/^BEGIN ISOLATION LEVEL SERIALIZABLE/)
  assert.equal(statements.at(-1).text,'COMMIT')
  assert.equal(statements.length,7)
  assert.equal(new Set(statements.map(s => s.connection)).size,1)
  for (const statement of statements) assert.doesNotMatch(statement.text,/123456789|987654321|Ledger|true/)
  assert.ok(statements.some(s => s.values?.includes(text)))
})

each('losing the connection inside a transaction is a typed failure',async (t,driver) => {
  const {store,start} = await ledger(t,driver)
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

each('other database errors are defects and release the connection',async (t,driver) => {
  const {store,start} = await ledger(t,driver,{max:1})
  const app = await start()
  await assert.rejects(app.note(1,'a\0b'),{name:'CrkDefect',message:/U\+0000/})
  await admin.query('ALTER TABLE "'+store.schema+'".rows RENAME TO moved')
  for (const call of [() => app.get(1),() => app.put(1,1),() => app.bump(1)])
    await assert.rejects(call(),error => error.name === 'CrkDefect' && error.cause.code === '42P01')
  await admin.query('ALTER TABLE "'+store.schema+'".moved RENAME TO rows')
  assert.equal((await app.bump(1)).tag,'Ok')
  await store.idle()
})

each('setup is safe to repeat and to run concurrently',async (t,driver) => {
  const {store,start} = await ledger(t,driver)
  const app = await start()
  await app.put(1,1)
  await Promise.all([1,2,3].map(() => store.adapter.setup()))
  assert.deepEqual((await app.get(1)).args[0].args,[1n])
  assert.throws(() => store.adapter.client.store({schema:'x"; DROP TABLE y'}),/schema name/)
  assert.throws(() => driver.make({}),/expects (a pg.Pool|the client)/)
})

test('postgres: a silent server does not hold up a cancelled call or keep its connection',limit,async t => {
  const {store,start} = await ledger(t,drivers.postgres)
  const link = await proxy()
  t.after(link.close)
  // One connection, so that a leaked or reused one would show.
  const name = store.schema+'_remote'
  const remote = store.connect(link.url,{name,max:1,cancel_timeout:1,query_timeout:3})
  const backends = async () => (await admin.query('SELECT pid FROM pg_stat_activity WHERE application_name = $1',[name])).rows
  for (const silentAt of ['read','between','commit']) {
    let before, reached
    const silent = new Promise(resolve => { reached = resolve })
    const quiet = async () => { before = await backends(); link.silence(true); reached() }
    const app = await start(intercept(remote,{transaction:{
      async read(next) {
        if (silentAt === 'read') await quiet()
        const value = await next()
        if (silentAt === 'between') { await quiet(); await new Promise(resolve => setTimeout(resolve,50)) }
        return value
      },
      async commit(next) { if (silentAt === 'commit') await quiet(); return next() }
    }}))
    const call = app.bump(1)
    await silent
    if (silentAt === 'commit')
      assert.deepEqual(await call,{tag:'Err',args:[{tag:'CommitUnknown',args:[]}]})
    else {
      const rejected = assert.rejects(call,{name:'CrkCancelled'}), began = performance.now()
      await app.stop()
      await rejected
      assert.ok(performance.now()-began < 2000,'the cancelled call waited for the server')
    }
    link.silence(false)
    assert.deepEqual((await (await start(remote)).bump(2)).tag,'Ok')
    const after = await backends()
    assert.equal(before.length,1)
    assert.ok(after.length === 1 && after[0].pid !== before[0].pid,'the connection was reused')
    await until(remote.client.idle,'the pool kept a connection')
  }
  assert.deepEqual((await (await start()).get(1)).args[0],{tag:'None',args:[]})
  assert.deepEqual((await (await start()).get(2)).args[0].args,[3n])
  await store.idle()
})

test('postgres: errors contain no connection string or parameter value',limit,async t => {
  const {store} = await ledger(t,drivers.postgres,{debug:true})
  const secret = 'parameter-value', signal = new AbortController().signal
  const password = new URL(connectionString).password
  await store.unique('T','one_value')
  await admin.query('ALTER TABLE "'+store.schema+'".rows ADD CHECK (id < 10)')
  const write = (adapter,id,value = secret) => () => adapter.write('T',id,value,signal)
  await write(store.adapter,1n)()
  for (const [run,expected] of [
    [write(store.adapter,2n),{databaseFailure:'unique',constraint:'one_value'}],
    [write(store.adapter,11n),{code:'23514'}],
    [write(await store.unreachable(),1n),{databaseFailure:'unavailable',code:'ECONNREFUSED'}],
    [write(await store.losing(false),3n,secret+' 3'),{databaseFailure:'unknown'}]
  ]) await assert.rejects(run,error => {
    const text = inspect(error,{depth:null,showHidden:true})
    for (const hidden of [secret,password,'hidden-password','postgres://']) assert.ok(!text.includes(hidden),'an error contains '+hidden)
    for (const [key,value] of Object.entries(expected)) assert.equal(error[key],value)
    return true
  })
})

test('postgres: a call stops waiting for a connection when cancelled or after queue_timeout',limit,async t => {
  const {store,start} = await ledger(t,drivers.postgres,{max:1,queue_timeout:1})
  const release = await store.occupy()
  try {
    const app = await start()
    const rejected = assert.rejects(app.get(1),{name:'CrkCancelled'})
    await until(() => store.adapter.client.waiting() === 1,'no call waited')
    await app.stop()
    await rejected
    assert.equal(store.adapter.client.waiting(),0)
    assert.deepEqual(await (await start()).get(1),{tag:'Err',args:[{tag:'DatabaseUnavailable',args:[]}]})
  } finally { release() }
  await store.idle()
})

test('postgres: client options do not change stored values',limit,async t => {
  const shout = {to:25,from:[25,1700],serialize:String,parse:() => 'changed'}
  const {start} = await ledger(t,drivers.postgres,{types:{shout},transform:{value:{from:() => 'changed'},undefined:null}})
  const app = await start()
  assert.equal((await app.save(1,2n**70n,true,'kept')).tag,'Ok')
  assert.deepEqual((await app.get(1)).args[0].args,[2n**70n])
  assert.deepEqual((await app.noted(1)).args[0].args,['kept'])
  assert.deepEqual((await app.flagged(1)).args[0].args,[true])
})

test('the PostgreSQL guide examples run as written',limit,async t => {
  const root = fileURLToPath(new URL('../../',import.meta.url))
  const blocks = new MarkdownIt().parse(readFileSync(join(root,'docs/tables.md'),'utf8'),{}).filter(b => b.type === 'fence')
  const dir = mkdtempSync(join(tmpdir(),'cork-tables-'))
  // The examples use the default schema, so they get a database of their own.
  const database = 'cork_docs_'+randomBytes(8).toString('hex')
  await admin.query('CREATE DATABASE '+database)
  t.after(async () => {
    rmSync(dir,{recursive:true,force:true})
    await admin.query('DROP DATABASE '+database+' WITH (FORCE)')
  })
  const url = new URL(connectionString)
  url.pathname = database
  const node = (...args) => {
    const env = {...process.env,DATABASE_URL:url.href}
    const {status,stdout,stderr} = spawnSync(process.execPath,args,{cwd:dir,env,encoding:'utf8',timeout:20000})
    assert.equal(status,0,stdout+stderr)
    return stdout.trim()
  }
  const only = match => {
    const found = blocks.filter(match)
    assert.equal(found.length,1)
    return found[0].content
  }
  mkdirSync(join(dir,'node_modules/@cstmr-ai'),{recursive:true})
  symlinkSync(root,join(dir,'node_modules/@cstmr-ai/cork'))
  for (const name of ['pg','postgres']) symlinkSync(join(root,'node_modules',name),join(dir,'node_modules',name))
  writeFileSync(join(dir,'package.json'),only(b => b.info === 'json'))
  writeFileSync(join(dir,'Counter.crk'),only(b => b.content.startsWith('module Counter ')))
  node(join(root,'lang/cork'),'build','Counter.crk')
  const example = name => only(b => b.content.includes('/lang/adapters/'+name+'.mjs'))
  writeFileSync(join(dir,'pg.mjs'),example('pg'))
  writeFileSync(join(dir,'postgres.mjs'),example('postgres'))
  // Each run takes the next number, whichever package stored the last one.
  assert.equal(node('pg.mjs'),'1n')
  assert.equal(node('pg.mjs'),'2n')
  assert.equal(node('postgres.mjs'),'3n')
})
