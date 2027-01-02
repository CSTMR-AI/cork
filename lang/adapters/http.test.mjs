import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'
import { build } from '../compiler/build.mjs'
import { httpClient } from './http.mjs'
import { fakeFetch } from './http-fake.mjs'

const source = `module Client export (call, bounded, next_id)
import Json
import HttpFetch
import HttpClient (Http, Request(..), Response(..), NetworkFailure, BadResponse, RequestRefused)

call : Request -> Response needs Http fails NetworkFailure, BadResponse, RequestRefused
call(outgoing) = Http.send(outgoing)

bounded : (Request, Duration) -> Response needs Http, Clock fails NetworkFailure, BadResponse, RequestRefused, Timeout
bounded(outgoing, limit) = Clock.timeout(limit) do
  Http.send(outgoing)
end

next_id : Request -> Maybe(Int) needs Http fails NetworkFailure, BadResponse, RequestRefused
next_id(outgoing) = match chain(
  Json.parse(Http.send(outgoing).body),
  value -> Json.decode_at(value, [Json.Key("id")], Json.as_int)
) do
  Ok(id) -> Some(id + 1)
  Err(_) -> None
end
`
let dir, program, network, runtime
before(async () => {
  dir = mkdtempSync(join(tmpdir(),'cork-http-'))
  writeFileSync(join(dir,'Client.crk'),source)
  build(join(dir,'Client.crk'))
  const load = name => import(pathToFileURL(join(dir,'out',name)))
  program = await load('Client.js')
  network = (await load('HttpFetch.js')).network
  runtime = await load('crk_runtime.js')
})
after(() => rmSync(dir,{recursive:true,force:true}))

async function start(t,host) {
  const {real_clock,real_js} = runtime
  const app = await program.start({Http:network,Clock:real_clock,Js:real_js},{host:{http_client:host}})
  t.after(() => app.stop())
  return app
}
async function listen(t,server) {
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(() => { server.closeAllConnections?.(); server.close() })
  return 'http://127.0.0.1:'+server.address().port
}
// Serve a function of a standard Request over HTTP. A throw cuts the connection.
const serve = respond => http.createServer(async (req,res) => {
  const gone = new AbortController()
  res.on('close',() => { if (!res.writableFinished) gone.abort() })
  const body = ['GET','HEAD'].includes(req.method) ? undefined : Buffer.concat(await req.toArray())
  try {
    const response = await respond(new Request('http://'+req.headers.host+req.url,
      {method:req.method,headers:req.headers,body,signal:gone.signal}))
    res.writeHead(response.status,[...response.headers].flat())
    res.flushHeaders()
    for await (const chunk of response.body ?? []) res.write(chunk)
    res.end()
  } catch { res.destroy() }
})
const transports = {
  async fetch(t,respond) {
    return {origins:[await listen(t,serve(respond)),await listen(t,serve(respond)),await listen(t,serve(respond))]}
  },
  async fake(t,respond) {
    return {origins:['http://a.test','http://b.test','http://c.test'],fetch:fakeFetch(respond)}
  }
}
// Each contract case runs unchanged on both transports. The last origin is not allowed.
function contract(name,body) {
  for (const [transport,open] of Object.entries(transports)) test(name+' · '+transport,{timeout:10000},async t => {
    const seen = []
    // Release unfinished answers at the end, so an adapter that ignores
    // cancellation fails its test and cannot hang the suite.
    const finished = Promise.withResolvers()
    t.after(finished.resolve)
    const server = {respond:() => new Response('ok'),finished:finished.promise}
    const {origins:[a,b,denied],fetch} = await open(t,request => {
      seen.push(request)
      return server.respond(request)
    })
    const app = await start(t,httpClient({origins:[a,b],maxBytes:64,fetch}))
    await body({app,server,seen,a,b,denied})
  })
}
const get = (url,fields) => ({method:{tag:'Get',args:[]},url,headers:[],body:{tag:'None',args:[]},...fields})
const post = (url,text,headers = []) => get(url,{method:{tag:'Post',args:[]},headers,body:{tag:'Some',args:[text]}})
const received = (status,body) => ({tag:'Ok',args:[{status,body}]})
const failed = (tag,...args) => ({tag:'Err',args:[{tag,args}]})

contract('sends every part of a request and keeps exact digits',async ({app,server,a}) => {
  server.respond = async r => Response.json([r.method,new URL(r.url).search,r.headers.get('x-tag'),await r.text()],{status:201})
  assert.deepEqual(await app.call(post(a+'/orders?q=1','雪',[['x-tag','one'],['X-Tag','two']])),
    received(201n,'["POST","?q=1","one, two","雪"]'))
  server.respond = () => new Response('{"id":9007199254740993}')
  assert.deepEqual(await app.next_id(get(a)),{tag:'Ok',args:[{tag:'Some',args:[9007199254740994n]}]})
  for (const tag of ['Head','Put','Patch','Delete','Options']) {
    server.respond = r => new Response(null,{status:r.method === tag.toUpperCase() ? 204 : 500})
    assert.deepEqual(await app.call(get(a,{method:{tag,args:[]}})),received(204n,''))
  }
})

contract('returns error statuses as responses',async ({app,server,a}) => {
  for (const status of [304,404,503]) {
    server.respond = () => new Response(status === 304 ? null : 'sorry',{status})
    assert.deepEqual(await app.call(get(a)),received(BigInt(status),status === 304 ? '' : 'sorry'))
  }
})

contract('separates network failures from bad responses',async ({app,server,a}) => {
  server.respond = () => { throw Object.assign(new Error('secret'),{code:'UND_ERR_SOCKET'}) }
  assert.deepEqual(await app.call(get(a)),failed('NetworkFailure','UND_ERR_SOCKET'))
  server.respond = () => new Response(new Uint8Array([0x7b,0xff]))
  assert.deepEqual(await app.call(get(a)),failed('BadResponse','response is not UTF-8'))
  server.respond = () => new Response('x'.repeat(64))
  assert.deepEqual(await app.call(get(a)),received(200n,'x'.repeat(64)))
  server.respond = () => new Response('x'.repeat(65))
  assert.deepEqual(await app.call(get(a)),failed('BadResponse','response too large'))
})

// Hold every answer. Resolve when the server sees the request abort,
// before it answers or, for /body, after it has sent part of the body.
function hang(server) {
  const started = Promise.withResolvers(), aborted = {'/':Promise.withResolvers(),'/body':Promise.withResolvers()}
  server.respond = request => {
    const {pathname} = new URL(request.url)
    request.signal.addEventListener('abort',aborted[pathname].resolve,{once:true})
    started.resolve()
    return pathname === '/' ? server.finished.then(() => new Response()) : new Response(new ReadableStream({
      start(c) { c.enqueue(Buffer.from('part')); server.finished.then(() => c.error()) }
    }))
  }
  return {started:started.promise,aborted:Object.values(aborted).map(p => p.promise)}
}

contract('a timeout aborts the request before and during the body',async ({app,server,a}) => {
  const {aborted} = hang(server)
  const calls = ['/','/body'].map(path => app.bounded(get(a+path),1000))
  assert.deepEqual(await Promise.all(calls),[failed('Timeout'),failed('Timeout')])
  await Promise.all(aborted)
})

contract('stopping the application aborts the request',async ({app,server,a}) => {
  const {started,aborted} = hang(server)
  const rejected = assert.rejects(app.call(get(a)),runtime.CrkCancelled)
  await started
  await app.stop()
  await Promise.all([rejected,aborted[0]])
})

contract('refuses disallowed requests before sending',async ({app,seen,a,denied}) => {
  const host = a.slice('http://'.length)
  for (const [request,reason] of [
    [get(denied),'origin not allowed'],
    [get('https://'+host),'origin not allowed'],
    [get('file:///etc/hosts'),'origin not allowed'],
    [get('http://user:secret@'+host),'URL contains credentials'],
    [get('/relative'),'invalid URL'],
    [get(a,{headers:[['Host','internal']]}),'header not allowed'],
    [get(a,{headers:[['Transfer-Encoding','chunked']]}),'header not allowed'],
    [get(a,{headers:[['x','secret\r\ny: z']]}),'invalid header'],
    [get(a,{body:{tag:'Some',args:['']}}),'GET and HEAD cannot have a body']
  ]) assert.deepEqual(await app.call(request),failed('RequestRefused',reason))
  assert.equal(seen.length,0)
})

const redirect = (status,location) => new Response(null,{status,headers:location === undefined ? {} : {location}})

contract('applies the origin rule to redirects',async ({app,server,seen,a,denied}) => {
  for (const [location,failure] of [
    [denied+'/x',['RequestRefused','origin not allowed']],
    ['file:///etc/hosts',['RequestRefused','origin not allowed']],
    [a.replace('//','//user:secret@'),['RequestRefused','URL contains credentials']],
    ['http://[',['BadResponse','invalid redirect']]
  ]) {
    server.respond = () => redirect(302,location)
    assert.deepEqual(await app.call(get(a)),failed(...failure))
  }
  assert.equal(seen.length,4)
  assert.ok(seen.every(r => r.url.startsWith(a)))
  server.respond = () => redirect(302,'/again')
  assert.deepEqual(await app.call(get(a)),failed('BadResponse','too many redirects'))
  assert.equal(seen.length,4+21)
})

contract('follows redirects without leaking credentials',async ({app,server,a,b}) => {
  const echo = async r => Response.json([r.method,r.headers.get('authorization'),r.headers.get('x-api-key'),
    r.headers.get('content-type'),await r.text()])
  const headers = [['authorization','secret'],['x-api-key','secret'],['content-type','text/csv']]
  for (const [status,location,expected] of [
    [303,'/end',['GET','secret','secret',null,'']],
    [302,'/end',['GET','secret','secret',null,'']],
    [307,'/end',['POST','secret','secret','text/csv','a,b']],
    [308,b+'/end',['POST',null,null,'text/csv','a,b']],
    [301,b+'/end',['GET',null,null,null,'']]
  ]) {
    server.respond = r => r.url.endsWith('/end') ? echo(r) : redirect(status,location)
    assert.deepEqual(await app.call(post(a,'a,b',headers)),received(200n,JSON.stringify(expected)))
  }
  server.respond = () => redirect(302)
  assert.deepEqual(await app.call(get(a)),received(302n,''))
})

test('rejects answers that are not HTTP or expand past the limit',async t => {
  let answer
  const origin = await listen(t,net.createServer(socket => {
    socket.on('error',() => {})
    socket.once('data',() => socket.end(answer))
  }))
  const app = await start(t,httpClient({origins:[origin],maxBytes:1000}))
  const gzip = body => Buffer.concat([Buffer.from('HTTP/1.1 200 OK\r\nContent-Encoding: gzip\r\nContent-Length: '+
    body.length+'\r\n\r\n'),body])
  for (const [bytes,failure] of [
    ['hello\r\n\r\n',['BadResponse','invalid HTTP response']],
    ['HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\nzz\r\n',['BadResponse','invalid HTTP response']],
    ['HTTP/1.1 200 OK\r\nX: '+'a'.repeat(70000)+'\r\n\r\n',['BadResponse','invalid HTTP response']],
    ['HTTP/1.1 200 OK\r\nContent-Length: 5\r\nContent-Length: 6\r\n\r\nhello',['BadResponse','invalid HTTP response']],
    ['HTTP/1.1 200 OK\r\nContent-Length: 5\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nhello\r\n0\r\n\r\n',
      ['BadResponse','invalid HTTP response']],
    ['HTTP/1.1 100 Continue\r\n\r\n',['BadResponse','invalid HTTP response']],
    ['HTTP/1.1 101 Switching Protocols\r\nUpgrade: x\r\nConnection: upgrade\r\n\r\n',['BadResponse','invalid HTTP response']],
    ['HTTP/1.1 200 OK\r\nContent-Encoding: '+Array(10).fill('gzip').join(', ')+'\r\nContent-Length: 2\r\n\r\nhi',
      ['BadResponse','invalid HTTP response']],
    [gzip(Buffer.from('not gzip')),['BadResponse','invalid HTTP response']],
    [gzip(gzipSync('x'.repeat(1e6))),['BadResponse','response too large']],
    ['HTTP/1.1 200 OK\r\nContent-Length: 50\r\n\r\ncut',['NetworkFailure','UND_ERR_SOCKET']]
  ]) {
    answer = bytes
    assert.deepEqual(await app.call(get(origin)),failed(...failure))
  }
})

// fetch does not report this, so the HTTP guide lists it as a limit.
test('a cut answer with no declared length arrives short without a failure',async t => {
  const text = Array.from({length:400},(_,i) => i*7919).join()
  const zipped = gzipSync(text)
  let answer
  const origin = await listen(t,net.createServer(socket => {
    socket.on('error',() => {})
    socket.once('data',() => socket.end(answer))
  }))
  const app = await start(t,httpClient({origins:[origin]}))
  for (const [header,body] of [['',Buffer.from(text)],['Content-Encoding: gzip\r\n',zipped]]) {
    answer = Buffer.concat([Buffer.from('HTTP/1.1 200 OK\r\n'+header+'Connection: close\r\n\r\n'),
      body.subarray(0,body.length/2)])
    const {tag,args:[response]} = await app.call(get(origin))
    assert.equal(tag,'Ok')
    assert.ok(response.body.length > 0 && response.body.length < text.length)
    assert.ok(text.startsWith(response.body))
  }
})

test('the fake can report a response that broke its framing',async t => {
  const fetch = fakeFetch(() => { throw Object.assign(new Error('secret'),{code:'UND_ERR_RES_CONTENT_LENGTH_MISMATCH'}) })
  const app = await start(t,httpClient({origins:['http://a.test'],fetch}))
  assert.deepEqual(await app.call(get('http://a.test')),failed('BadResponse','invalid HTTP response'))
})

test('the fake runs a program with the network disabled',async t => {
  t.mock.method(net.Socket.prototype,'connect',() => assert.fail('opened a connection'))
  const fetch = fakeFetch(r => r.url === 'https://api.test/orders/7' ? new Response('{"id":7}') : Response.error())
  const app = await start(t,httpClient({origins:['https://api.test'],fetch}))
  assert.deepEqual(await app.next_id(get('https://api.test/orders/7')),{tag:'Ok',args:[{tag:'Some',args:[8n]}]})
  assert.deepEqual(await app.call(get('https://api.test/')),failed('NetworkFailure','network error'))
})

test('rejects an invalid configuration',() => {
  for (const origins of [undefined,[],'https://a.test',['a.test'],['https://a.test/'],['https://u:p@a.test'],['ftp://a.test'],['null']])
    assert.throws(() => httpClient({origins}),TypeError)
  for (const maxBytes of [0,1.5,Infinity]) assert.throws(() => httpClient({origins:['https://a.test'],maxBytes}),TypeError)
})
