import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { validateHeaderName, validateHeaderValue } from 'node:http'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Hono } from 'hono'
import { check } from '../checker/check.mjs'
import { build } from '../compiler/build.mjs'
import { requestHandler } from './http-handler.mjs'
import { nodeListener } from './http-node.mjs'

const source = `module Shop export (handle, loose, echo, SoldOut, Unknown)
import HttpClient (Method(..))
import HttpServer (Incoming(..), Reply(..), InvalidBody, decode_body)
import Json

error SoldOut
error Unknown(Int)

foreign "host:stock" do
  reserve : Int -> Bool needs Js fails JsError, BadData
end

order : Incoming -> Int needs Js, Clock fails InvalidBody, SoldOut, Unknown, Timeout, JsError, BadData
order(incoming) = do
  id = decode_body(incoming, body -> Json.decode_at(body, [Json.Key("id")], Json.as_int))
  found = Clock.timeout(milliseconds(if id == 3 then 200 else 60000)) do
    reserve(id)
  end
  if id == 404 then fail Unknown(id) else if not found then fail SoldOut else id + 1
end

say : (Int, Text) -> Reply
say(status, body) = { status: status, headers: [], body: body }

handle : Incoming -> Reply needs Js, Clock
handle(incoming) = do
  result = attempt do
    order(incoming)
  end
  match result do
    Ok(next) -> { status: 201, headers: [("set-cookie", "a=1"), ("set-cookie", "b=2")], body: show(next) }
    Err(InvalidBody(Json.Invalid(offset, reason))) -> say(400, show(offset) <> " " <> reason)
    Err(InvalidBody(_)) -> say(422, "")
    Err(SoldOut) -> say(409, "Sold out")
    Err(Unknown(_)) -> say(404, "")
    Err(Timeout) -> say(504, "")
    Err(JsError(_)) -> say(502, "")
    Err(BadData(_)) -> say(502, "")
  end
end

loose : Incoming -> Reply needs Js, Clock fails InvalidBody, SoldOut, Unknown, Timeout, JsError, BadData
loose(incoming) = say(200, show(order(incoming)))

echo : Incoming -> Reply
echo(incoming) = say(200, incoming.body)
`
let dir, program, runtime
before(async () => {
  dir = mkdtempSync(join(tmpdir(),'cork-handler-'))
  writeFileSync(join(dir,'Shop.crk'),source)
  build(join(dir,'Shop.crk'))
  const load = name => import(pathToFileURL(join(dir,'out',name+'.js')))
  ;[program,runtime] = await Promise.all(['Shop','crk_runtime'].map(load))
})
after(() => rmSync(dir,{recursive:true,force:true}))

// Each transport turns a handler into a function with the same signature. The
// direct call is the fake. The others send the request to a server on loopback.
async function remote(t,handler) {
  const server = createServer(nodeListener(handler,assert.fail)).listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(() => { server.closeAllConnections(); server.close() })
  return async request => {
    const {pathname,search} = new URL(request.url), {method,headers,signal} = request
    const body = request.body ? await request.arrayBuffer() : undefined
    return fetch('http://127.0.0.1:'+server.address().port+pathname+search,{method,headers,body,signal})
  }
}
const transports = {
  direct:async (_,handler) => handler,
  node:remote,
  hono(t,handler) {
    const app = new Hono()
    app.all('*',context => handler(context.req.raw))
    return remote(t,app.fetch)
  }
}
function contract(name,body) {
  for (const [transport,connect] of Object.entries(transports))
    test(name+' · '+transport,{timeout:20000},t => body(t,handler => connect(t,handler)))
}

async function open(t,reserve = () => true,method = 'handle') {
  const {real_js,real_clock,withSignal} = runtime, reports = []
  const app = await program.start({Js:real_js,Clock:real_clock},{host:{stock:{reserve}}})
  t.after(() => app.stop())
  const handler = requestHandler({
    handle:(incoming,signal) => withSignal(app,signal)[method](incoming),
    report:problem => { reports.push(problem) }
  })
  return {app,handler,reports}
}
// Handlers that need no service return the reply itself.
const pure = (handle,options) => requestHandler({
  handle:async incoming => runtime.ok(handle(incoming)),report:assert.fail,maxBytes:16,...options
})
const post = (body,init) => new Request('http://shop.test/orders',{method:'POST',body,...init})
const answer = async response => [response.status,await response.text()]

contract('decodes the method, path, query, headers and body',async (t,connect) => {
  let incoming
  const handler = await connect(pure(value => { incoming = value; return program.echo(value) },{maxBytes:64}))
  const response = await handler(new Request('http://shop.test/orders/a%2Fb/%E9%9B%AA/?tag=x+y&tag=%2B&flag&k=a=b',
    {method:'PATCH',headers:{'X-Tag':'One'},body:'\ufeff{"id":9007199254740993}'}))
  assert.deepEqual(await answer(response),[200,'{"id":9007199254740993}'])
  const {headers,...rest} = incoming
  assert.deepEqual(rest,{method:{tag:'Patch',args:[]},path:['orders','a/b','雪',''],
    query:[['tag','x y'],['tag','+'],['flag',''],['k','a=b']],body:'{"id":9007199254740993}'})
  assert.deepEqual(headers.find(([name]) => name === 'x-tag'),['x-tag','One'])
  await handler(new Request('http://shop.test'))
  assert.deepEqual({...incoming,headers:[]},{method:{tag:'Get',args:[]},path:[],query:[],headers:[],body:''})
})

contract('passes unusual path segments through unchanged',async (t,connect) => {
  let path
  const handler = await connect(pure(incoming => { path = incoming.path; return program.echo(incoming) }))
  await handler(new Request('http://shop.test/files/..%2Fx/%00/a%5Cb//c'))
  assert.deepEqual(path,['files','../x','\0','a\\b','','c'])
  // The URL parser resolves a whole dot segment, encoded or not, before this.
  await handler(new Request('http://shop.test/files/a/../%2E%2E/b/./c'))
  assert.deepEqual(path,['b','c'])
})

contract('rejects unreadable requests before calling Cork',async (t,connect) => {
  const handler = await connect(pure(() => assert.fail('called Cork')))
  const text = type => ({headers:{'content-type':type}})
  for (const [request,status,phrase] of [
    [new Request('http://shop.test/%ff'),400,'Bad Request'],
    [new Request('http://shop.test/%zz'),400,'Bad Request'],
    [new Request('http://shop.test/?a=%ff'),400,'Bad Request'],
    [post(new Uint8Array([0xff])),400,'Bad Request'],
    [post('x'.repeat(17)),413,'Payload Too Large'],
    [post('x',{headers:{'content-encoding':'gzip'}}),415,'Unsupported Media Type'],
    [post('x',text('text/plain; charset="latin1"')),415,'Unsupported Media Type'],
    [new Request('http://shop.test/',{method:'PROPFIND'}),501,'Not Implemented']
  ]) assert.deepEqual(await answer(await handler(request)),[status,phrase])
  const accepted = await connect(pure(program.echo))
  for (const init of [{},text('application/json; charset=UTF-8'),{headers:{'content-encoding':'identity'}}])
    assert.equal((await accepted(post('x'.repeat(16),init))).status,200)
})

// The adapter must read each header as HTTP and the platform read it, and
// refuse one it cannot read that way. Finding text inside a header does neither.
test('judges every request header it interprets by the rules of HTTP',async () => {
  const handler = pure(program.echo)
  const cases = {
    'content-type':[
      [200,'text/plain','TEXT/PLAIN; CHARSET=UTF-8','text/plain; charset="utf\\-8"','text/plain; charset=utf8 ; a=b',
        ' text/plain;charset=utf-8\t','text/plain; note="x;charset=latin1"; charset=utf-8',
        'text/plain; note="a, b"; charset=utf-8','multipart/form-data; boundary="charset=latin1"',
        'text/plain; xcharset=latin1','text/plain; charset=utf-8; charset=latin1',''],
      [415,'text/plain; charset=latin1','text/plain;CharSet="ISO-8859-1"','text/plain ; charset=latin1',
        'text/plain;;charset=latin1','text/plain; name="notes;charset=utf-8"; charset=iso-8859-1',
        'text/plain; charset=""','text/plain; charset=latin1; charset=utf-8',
        'text/plain;charset=utf-8, text/plain;charset=latin1','text/plain; charset="utf-8", a/b; charset=latin1',
        'text; charset=latin1','charset=utf-8','nonsense']
    ],
    'content-encoding':[
      [200,'','identity','IDENTITY','identity, identity',' identity\t,identity ',','],
      [415,'gzip','br','identity, gzip','gzip, identity','"identity"','identity;q=1','x-identity']
    ],
    'content-length':[
      [200,'0','1','016',' 16 ','1, 1'],
      [413,'17','99999999999999999999','17, 17'],
      [400,'','-1','+1','0x1','1e1','1.0','1 1','1, 2','1,','abc']
    ]
  }
  for (const [name,groups] of Object.entries(cases)) for (const [status,...values] of groups) for (const value of values) {
    const request = post('x',{headers:{[name.toUpperCase()]:value}})
    assert.equal((await handler(request)).status,status,name+' '+JSON.stringify(value))
  }
  // A header sent twice arrives as one list.
  for (const [name,first,second,status] of [['content-type','text/plain','text/plain;charset=latin1',415],
    ['content-encoding','identity','gzip',415],['content-length','1','2',400]]) {
    const headers = new Headers([[name,first],[name,second]])
    assert.equal((await handler(post('x',{headers}))).status,status,name+' twice')
  }
})

test('stops at a declared or actual body limit',async () => {
  const handler = pure(() => assert.fail('called Cork'))
  let pulled = 0
  const endless = () => new ReadableStream({pull(c) { pulled++; c.enqueue(new Uint8Array(8)) }})
  assert.equal((await handler(post(endless(),{duplex:'half'}))).status,413)
  assert.ok(pulled < 10,'read past the limit')
  pulled = 0
  assert.equal((await handler(post(endless(),{duplex:'half',headers:{'content-length':'17'}}))).status,413)
  assert.ok(pulled < 2,'read a body declared too large')
})

contract('maps invalid JSON to the chosen status',async (t,connect) => {
  const {handler,reports} = await open(t)
  const send = await connect(handler)
  assert.deepEqual(await answer(await send(post('{secret'))),[400,'1 expected a key'])
  for (const body of ['{}','{"id":"secret"}','[1]']) assert.deepEqual(await answer(await send(post(body))),[422,''])
  assert.deepEqual(reports,[])
})

contract('returns the status chosen for each failure',async (t,connect) => {
  const {handler,reports} = await open(t,(id,signal) => {
    if (id === 1n) return false
    if (id === 2n) throw new Error('secret')
    if (id === 3n) return new Promise((_,reject) => signal.addEventListener('abort',() => reject(signal.reason)))
    return id === 4n ? 'not a Bool' : true
  })
  const send = await connect(handler)
  const created = await send(post('{"id":9007199254740993}'))
  assert.deepEqual(created.headers.getSetCookie(),['a=1','b=2'])
  assert.deepEqual(await answer(created),[201,'9007199254740994'])
  for (const [id,expected] of [[1,[409,'Sold out']],[404,[404,'']],[2,[502,'']],[3,[504,'']],[4,[502,'']]])
    assert.deepEqual(await answer(await send(post('{"id":'+id+'}'))),expected)
  assert.deepEqual(reports,[])
})

const generic = [500,'Internal Server Error']

test('an unmapped failure fails the check or gives a generic 500',async t => {
  const filename = join(dir,'Shop.crk')
  assert.throws(() => check(source.replace('    Err(SoldOut) -> say(409, "Sold out")\n',''),{filename}),/non-exhaustive patterns/)
  assert.throws(() => check(source.replace('Err(SoldOut) -> say(409, "Sold out")','Err(SoldOut) -> fail SoldOut'),{filename}),
    /handle omits fails Shop.SoldOut/)
  const {handler,reports} = await open(t,() => false,'loose')
  assert.deepEqual(await answer(await handler(post('{"id":7}'))),generic)
  assert.deepEqual(reports,[{kind:'failure',error:{tag:'SoldOut',args:[]}}])
  if (!process.env.CRK_TSC) return
  writeFileSync(join(dir,'types.mts'),`import { requestHandler } from ${JSON.stringify(new URL('http-handler.mjs',import.meta.url).pathname)}
import { start } from './out/Shop.js'
import { real_clock, real_js, withSignal } from './out/crk_runtime.js'
const app = await start({ Js: real_js, Clock: real_clock })
requestHandler({ handle: (incoming, signal) => withSignal(app, signal).handle(incoming), report: console.error })
// @ts-expect-error This function can still fail.
requestHandler({ handle: incoming => app.loose(incoming), report: console.error })
// @ts-expect-error Failures need somewhere to go.
requestHandler({ handle: incoming => app.handle(incoming) })
`)
  execFileSync(process.env.CRK_TSC,['--strict','--noEmit','--target','ES2024','--module','NodeNext','types.mts'],{cwd:dir,stdio:'inherit'})
})

contract('a defect is reported and never described to the client',async (t,connect) => {
  const {handler,reports} = await open(t)
  const {real_js,real_clock} = runtime
  // No host callback is bound, which is a configuration defect.
  const broken = await program.start({Js:real_js,Clock:real_clock})
  t.after(() => broken.stop())
  const send = await connect(requestHandler({
    handle:incoming => broken.handle(incoming),report:problem => { reports.push(problem) }
  }))
  const response = await send(post('{"id":7}'))
  assert.deepEqual(await answer(response),generic)
  assert.equal(reports[0].kind,'defect')
  assert.ok(reports[0].error instanceof runtime.CrkDefect && /host callback/.test(reports[0].error.message))
  assert.equal((await (await connect(handler))(post('{"id":7}'))).status,201)
})

contract('an invalid reply sends none of its headers',async (t,connect) => {
  const cookie = ['set-cookie','session=secret']
  for (const reply of [
    {status:101n,headers:[cookie],body:''},
    {status:600n,headers:[cookie],body:''},
    {status:200n,headers:[cookie,['x','a\r\nb: c']],body:''},
    {status:200n,headers:[cookie,['Content-Length','1']],body:''}
  ]) {
    const reports = []
    const handler = await connect(pure(() => reply,{report:problem => { reports.push(problem.kind) }}))
    const response = await handler(post('x'))
    assert.deepEqual(response.headers.getSetCookie(),[])
    assert.equal(response.headers.get('x'),null)
    assert.deepEqual(await answer(response),generic)
    assert.deepEqual(reports,['defect'])
  }
  for (const status of [204n,205n,304n]) {
    const handler = await connect(pure(() => ({status,headers:[cookie],body:'dropped'})))
    const response = await handler(post('x'))
    assert.equal(await response.text(),'')
    assert.equal(response.headers.get('set-cookie'),cookie[1])
  }
  const head = await (await connect(pure(program.echo)))(new Request('http://shop.test',{method:'HEAD'}))
  assert.deepEqual([await head.text(),head.headers.get('content-type')],['','text/plain;charset=UTF-8'])
})

// Response and Headers accept more than HTTP does, so the adapter must not
// leave it to them to judge what the program returned.
async function replied(reply) {
  const reports = []
  const response = await pure(() => reply,{report:problem => { reports.push(problem.kind) }})(post('x'))
  return {response,reports}
}
async function refused(reply,label) {
  const {response,reports} = await replied(reply)
  assert.deepEqual([...response.headers.keys()],['content-type'],label)
  assert.deepEqual([...await answer(response),reports],[...generic,['defect']],label)
}
const cookie = ['set-cookie','session=secret']

test('only a status from 200 to 599 is sent',async () => {
  for (const status of [200n,204n,299n,304n,404n,599n]) {
    const {response,reports} = await replied({status,headers:[cookie],body:''})
    assert.deepEqual([response.status,reports],[Number(status),[]])
  }
  // A Response keeps only the low bits of a large number.
  for (const status of [-65336n,-1n,0n,99n,101n,199n,600n,999n,65736n,2n**32n+200n,2n**64n+200n,200,200.5,'200'])
    await refused({status,headers:[cookie],body:''},'status '+status)
})

test('every header sent is one that Node can send',async () => {
  const characters = [...Array(0x180).keys(),0x2028,0xd800,0xfeff,0x1f600].map(n => String.fromCodePoint(n))
  for (const c of characters) for (const pair of [['x-a','a'+c+'b'],['x-a',c+'a'],['x-a','a'+c],['x'+c+'y','v']]) {
    const {response,reports} = await replied({status:200n,headers:[cookie,pair],body:''})
    const label = JSON.stringify(pair)
    if (response.status === 200) {
      assert.deepEqual(reports,[],label)
      for (const [name,value] of response.headers) { validateHeaderName(name); validateHeaderValue(name,value) }
    } else await refused({status:200n,headers:[cookie,pair],body:''},label)
    // Only what HTTP allows inside a value or a name gets through.
    if (pair[1] === 'a'+c+'b') assert.equal(response.status === 200,/^[\t\x20-\x7e\x80-\xff]$/.test(c),label)
    if (pair[1] === 'v') assert.equal(response.status === 200,/^[!#$%&'*+.^_`|~0-9a-z-]$/i.test(c),label)
  }
})

test('a HEAD request gets no body, whatever the answer',async () => {
  const head = (path,init) => new Request('http://shop.test/'+path,{method:'HEAD',...init})
  const broken = pure(() => { throw new Error('defect') },{report() {}})
  const stopped = requestHandler({handle:async () => { throw Object.assign(new Error(),{name:'CrkStopped'}) },report:assert.fail})
  for (const [response,status] of [
    [await broken(head('')),500],
    [await stopped(head('')),503],
    [await broken(head('%ff')),400],
    [await broken(head('',{headers:{'content-length':'17'}})),413],
    [await broken(head('',{signal:AbortSignal.abort()})),499]
  ]) assert.deepEqual([response.status,response.body],[status,null])
})

test('a failing report does not change the response',async t => {
  const unhandled = []
  const listen = reason => unhandled.push(reason)
  process.on('unhandledRejection',listen)
  t.after(() => process.off('unhandledRejection',listen))
  const broken = () => { throw new Error('defect') }
  for (const report of [() => { throw new Error('report') },() => Promise.reject(new Error('report')),() => new Promise(() => {})])
    assert.deepEqual(await answer(await pure(broken,{report})(post('x'))),generic)
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(unhandled,[])
})

contract('a client that leaves cancels its own call',async (t,connect) => {
  const started = Promise.withResolvers(), aborted = Promise.withResolvers()
  const {handler,reports} = await open(t,(id,signal) => id !== 1n || new Promise(resolve => {
    signal.addEventListener('abort',() => { aborted.resolve(); resolve(true) })
    started.resolve()
  }))
  const send = await connect(handler), client = new AbortController()
  // A direct call gets the answer that no real client would receive.
  const gone = send(post('{"id":1}',{signal:client.signal})).then(r => r.status,error => error.name)
  await started.promise
  const other = send(post('{"id":5}'))
  client.abort()
  await aborted.promise
  assert.ok([499,'AbortError'].includes(await gone))
  assert.equal((await other).status,201)
  assert.deepEqual(reports,[])
})

test('a client that leaves before the call starts never reaches Cork',{timeout:10000},async () => {
  const unused = pure(() => assert.fail('called Cork')), leaving = new AbortController()
  const upload = unused(post(new ReadableStream(),{duplex:'half',signal:leaving.signal}))
  leaving.abort()
  assert.equal((await upload).status,499)
  assert.equal((await unused(post('x',{signal:AbortSignal.abort()}))).status,499)
})

test('a stopping application answers 503',{timeout:10000},async t => {
  const started = Promise.withResolvers()
  const {app,handler,reports} = await open(t,(_,signal) => new Promise(resolve => {
    signal.addEventListener('abort',() => resolve(true))
    started.resolve()
  }))
  const running = handler(post('{"id":1}'))
  await started.promise
  await app.stop()
  for (const response of [await running,await handler(post('{"id":2}'))])
    assert.deepEqual(await answer(response),[503,'Service Unavailable'])
  assert.deepEqual(reports,[])
})

test('rejects an invalid configuration',() => {
  const valid = {handle() {},report() {}}
  for (const wrong of [{handle:undefined},{report:undefined},{maxBytes:0},{maxBytes:Infinity}])
    assert.throws(() => requestHandler({...valid,...wrong}),TypeError)
})
