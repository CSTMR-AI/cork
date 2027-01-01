import { expect, test } from 'vitest'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { PGlite } from '@electric-sql/pglite'
import { generateKeyPair, SignJWT } from 'jose'
import { server } from './server.mjs'
import { counterStore } from './counter.mjs'
import { openFeed } from './fetch.mjs'
import { popular } from './postgres.mjs'
import { configuration } from './config.mjs'
import { authenticate } from './auth.mjs'
import { record } from './logging.mjs'
import { CrkCancelled, unwrap } from './build/crk_runtime.js'
import { greet } from './build/Greeting.js'

test('a blank name is a typed failure',()=>{
  for (const name of ['', ' ', '\u00a0'])
    expect(greet({name})).toMatchObject({tag:'Err',args:[{tag:'BlankName'}]})
})

test('HTTP distinguishes malformed input, typed failure and success',async ()=>{
  const host = server().listen(0,'127.0.0.1')
  await once(host,'listening')
  try {
    const post = body=>fetch('http://127.0.0.1:'+host.address().port+'/greet',{method:'POST',body})
    for (const body of ['{','{"name":4}']) expect((await post(body)).status).toBe(400)
    expect((await post('{"name":" "}')).status).toBe(422)
    expect((await post('{"name":"\u00a0"}')).status).toBe(422)
    const response = await post('{"name":"\u00a0Ada "}')
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('Hello, Ada')
  } finally {
    await new Promise(resolve=>host.close(resolve))
  }
})

test('React subscribers see successive snapshots from one provider',async ()=>{
  const store = await counterStore()
  try {
    const seen = [store.getSnapshot()]
    const unsubscribe = store.subscribe(()=>seen.push(store.getSnapshot()))
    await store.increment()
    await store.increment()
    unsubscribe()
    await store.increment()
    expect(seen).toEqual([0n,1n,2n])
    expect(store.getSnapshot()).toBe(3n)
  } finally { await store.stop() }
})

test('native fetch reads the response body on loopback',async ()=>{
  const host = createServer((req,res)=>res.end('\u00a0'+req.url+'  ')).listen(0,'127.0.0.1')
  await once(host,'listening')
  try {
    const app = await openFeed(fetch,'http://127.0.0.1:'+host.address().port)
    try {
      expect(unwrap(await app.read('tea time'))).toBe('/tea%20time')
    } finally { await app.stop() }
  } finally { await new Promise(resolve=>host.close(resolve)) }
})

test('a fake fetch returns text and HTTP errors cross as JsError',async ()=>{
  const feed = await openFeed(async url=>new Response('tea',{status:url.pathname==='/tea' ? 200 : 404}))
  try {
    expect(unwrap(await feed.read('tea'))).toBe('tea')
    expect(await feed.read('missing')).toMatchObject({tag:'Err',args:[{tag:'JsError'}]})
  } finally { await feed.stop() }
})

test('stopping the app aborts fetch and waits for its settlement',async ()=>{
  const started = Promise.withResolvers()
  const events = []
  const feed = await openFeed((url,{signal})=>new Promise((resolve,reject)=>{
    signal.addEventListener('abort',()=>{
      events.push('abort')
      setImmediate(()=>{ events.push('settled'); reject(signal.reason) })
    },{once:true})
    started.resolve()
  }))
  const rejected = expect(feed.read('tea')).rejects.toBeInstanceOf(CrkCancelled)
  await started.promise
  await feed.stop()
  expect(events).toEqual(['abort','settled'])
  await rejected
})

test('PostgreSQL groups orders by item within one region',async ()=>{
  const db = new PGlite()
  try {
    await db.exec(`CREATE TABLE orders (region text, item text);
      INSERT INTO orders VALUES ('east','tea'),('east','tea'),('east','coffee'),('west','coffee')`)
    expect(await popular(db,'east')).toEqual(['tea'])
    expect(await popular(db,"east' OR true --")).toEqual([])
  } finally { await db.close() }
},20000)

test('startup accepts a valid port and rejects missing, invalid and out-of-range values',()=>{
  expect(configuration({PORT:'8080',APP_NAME:' Cards\u00a0'})).toEqual({port:8080n,name:'Cards'})
  for (const PORT of [undefined,'abc','0','65536'])
    expect(()=>configuration({PORT,APP_NAME:'Cards'})).toThrow()
  for (const APP_NAME of [' ', '\u00a0'])
    expect(()=>configuration({PORT:'8080',APP_NAME})).toThrow()
})

test('only a verified subject reaches the Cork greeting',async ()=>{
  const {publicKey,privateKey} = await generateKeyPair('ES256')
  const sign = (audience,subject='Ada')=>new SignJWT({}).setProtectedHeader({alg:'ES256'})
    .setIssuer('https://issuer.example').setAudience(audience).setSubject(subject)
    .setExpirationTime('1m').sign(privateKey)
  const token = await sign('cards')
  expect(await authenticate(publicKey,token)).toBe('Welcome, Ada')
  await expect(authenticate(publicKey,await sign('cards','\u00a0'))).rejects.toThrow()
  await expect(authenticate(publicKey,await sign('other'))).rejects.toThrow()
  await expect(authenticate((await generateKeyPair('ES256')).publicKey,token)).rejects.toThrow()
})

test('pino receives one structured record from Console',async ()=>{
  const lines = []
  await record({write:line=>lines.push(JSON.parse(line))})
  expect(lines).toMatchObject([{level:30,source:'cork',msg:'Ready'}])
})
