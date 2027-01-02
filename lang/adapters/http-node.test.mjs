import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import net from 'node:net'
import { promisify } from 'node:util'
import { nodeListener } from './http-node.mjs'

// These tests write and read raw bytes. The handler contract is tested in
// http-handler.test.mjs, where it also runs through this listener.
async function serve(t,handler) {
  const reports = [], sockets = []
  const server = createServer(nodeListener(handler,problem => { reports.push(problem) })).listen(0,'127.0.0.1')
  server.on('connection',socket => sockets.push(socket))
  await once(server,'listening')
  t.after(() => { server.closeAllConnections(); server.close() })
  const connect = text => {
    const client = net.connect(server.address().port,'127.0.0.1').on('error',() => {})
    client.write(text)
    return client
  }
  async function ask(text) {
    let answer = ''
    for await (const data of connect(text)) answer += data
    return answer.replace(/^Date: .*\r\n/m,'')
  }
  return {ask,connect,reports,sockets}
}
const line = (method,target,...headers) =>
  [method+' '+target+' HTTP/1.1','Host: evil.test','Connection: close',...headers,'',''].join('\r\n')

test('bodyless answers send exact bytes',async t => {
  const {ask} = await serve(t,request => {
    const status = Number(new URL(request.url).pathname.slice(1))
    return new Response([204,205,304].includes(status) ? null : 'body',{status,headers:{'x-tag':'1'}})
  })
  const head = (status,...rest) => ['HTTP/1.1 '+status,...rest,'Connection: close'].join('\r\n')
  for (const [request,expected] of [
    [line('GET','/204'),head('204 No Content','x-tag: 1')+'\r\n\r\n'],
    [line('GET','/205'),head('205 Reset Content','x-tag: 1')+'\r\nContent-Length: 0\r\n\r\n'],
    [line('GET','/304'),head('304 Not Modified','x-tag: 1')+'\r\n\r\n'],
    [line('HEAD','/200'),head('200 OK','content-type: text/plain;charset=UTF-8','x-tag: 1')+'\r\n\r\n'],
    [line('GET','/200'),head('200 OK','content-type: text/plain;charset=UTF-8','x-tag: 1')+
      '\r\nTransfer-Encoding: chunked\r\n\r\n4\r\nbody\r\n0\r\n\r\n'],
    // An informational status is not a final answer, so Response rejects it.
    [line('GET','/103'),head('500 Internal Server Error','content-type: text/plain;charset=UTF-8')+
      '\r\nTransfer-Encoding: chunked\r\n\r\n15\r\nInternal Server Error\r\n0\r\n\r\n']
  ]) assert.equal(await ask(request),expected)
})

test('a disconnected client cancels its call',{timeout:10000},async t => {
  const entered = new Map(), ended = new Map()
  const wait = (map,path) => {
    if (!map.has(path)) map.set(path,Promise.withResolvers())
    return map.get(path)
  }
  const {connect,reports} = await serve(t,async request => {
    const {pathname} = new URL(request.url)
    request.signal.addEventListener('abort',() => wait(ended,pathname).resolve(),{once:true})
    wait(entered,pathname).resolve()
    if (pathname === '/upload') await request.text()
    if (pathname === '/answer') return new Response(new ReadableStream({start(c) { c.enqueue(new Uint8Array(1)) }}))
    await wait(ended,pathname).promise
    return new Response()
  })
  for (const [path,...headers] of [['/call'],['/upload','Content-Length: 10'],['/answer']]) {
    const client = connect(line(headers.length ? 'POST' : 'GET',path,...headers))
    await wait(entered,path).promise
    if (path === '/answer') await once(client,'data')
    client.destroy()
    await wait(ended,path).promise
  }
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(reports,[])
})

test('an early answer closes the connection',{timeout:10000},async t => {
  const {connect,sockets} = await serve(t,() => new Response('no',{status:413}))
  const client = connect('POST / HTTP/1.1\r\nHost: a\r\nContent-Length: 100000000\r\n\r\n')
  const [answer] = await once(client,'data')
  assert.match(String(answer),/^HTTP\/1\.1 413 [^]*connection: close/i)
  const block = Buffer.alloc(1e6)
  while (!client.destroyed && client.writable) await new Promise(resolve => client.write(block,() => setImmediate(resolve)))
  assert.ok(sockets[0].destroyed && sockets[0].bytesRead < 5e6,'read '+sockets[0].bytesRead)
})

test('keeps a connection open after a complete upload',async t => {
  const {connect,sockets} = await serve(t,async request => new Response(await request.text()))
  const post = 'POST / HTTP/1.1\r\nHost: a\r\nContent-Length: 2\r\n\r\nhi'
  const client = connect(post)
  for (let i=0;i<2;i++) {
    let answer = ''
    while (!answer.endsWith('0\r\n\r\n')) answer += (await once(client,'data'))[0]
    assert.match(answer,/\r\n2\r\nhi\r\n/)
    if (!i) client.write(post)
  }
  assert.equal(sockets.length,1)
  client.destroy()
})

test('unusual request targets are rejected',async t => {
  const urls = []
  const {ask} = await serve(t,request => { urls.push(request.url); return new Response() })
  assert.match(await ask(line('GET','//evil.test/a')),/^HTTP\/1\.1 200/)
  assert.deepEqual(urls.splice(0),['http://localhost//evil.test/a'])
  for (const [request,status] of [
    [line('GET','http://evil.test/'),400],
    [line('OPTIONS','*'),400],
    [line('GET','/','Content-Length: 1')+'x',400],
    [line('TRACE','/'),501]
  ]) assert.match(await ask(request),new RegExp('^HTTP/1\\.1 '+status))
  assert.deepEqual(urls,[])
})

test('a handler that throws gives a plain 500',async t => {
  const error = new Error('secret')
  const {ask,reports} = await serve(t,() => { throw error })
  const answer = await ask(line('GET','/'))
  assert.match(answer,/^HTTP\/1\.1 500 /)
  assert.ok(!answer.includes('secret'))
  assert.deepEqual(reports,[{kind:'defect',error}])
})

const failures = {
  handler:error => () => { throw error },
  body:error => () => new Response(new ReadableStream({start(c) { c.enqueue(new Uint8Array(1)) },pull(c) { c.error(error) }})),
  unsent:error => () => ({status:200,get headers() { throw error }})
}

test('a failing report does not escape or change the answer',async t => {
  const unhandled = [], listen = reason => unhandled.push(reason)
  process.on('unhandledRejection',listen)
  t.after(() => process.off('unhandledRejection',listen))
  const error = new Error('secret'), received = []
  for (const fail of [() => { throw new Error('report') },() => Promise.reject(new Error('report'))]) {
    const report = problem => { received.push(problem); return fail() }
    const server = createServer((req,res) => nodeListener(failures[req.url.slice(1)](error),report)(req,res)).listen(0,'127.0.0.1')
    t.after(() => { server.closeAllConnections(); server.close() })
    await once(server,'listening')
    const url = 'http://127.0.0.1:'+server.address().port
    const response = await fetch(url+'/handler')
    assert.deepEqual([response.status,await response.text()],[500,'Internal Server Error'])
    await assert.rejects(fetch(url+'/body').then(r => r.text()),TypeError)
  }
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(received.length,4)
  for (const problem of received) assert.ok(problem.kind === 'defect' && problem.error === error)
  assert.deepEqual(unhandled,[])
})

test('the default log never contains the error',{timeout:10000},async () => {
  // A separate process shows everything that reaches its output.
  const script = `import { createServer } from 'node:http'
import { once } from 'node:events'
import { nodeListener } from ${JSON.stringify(new URL('http-node.mjs',import.meta.url).href)}
const error = new Error('secret-message',{cause:new Error('secret-cause')})
error.stack += ' secret-stack'
for (const handler of [${Object.values(failures).map(make => '('+make+')(error)')}]) {
  const server = createServer(nodeListener(handler)).listen(0,'127.0.0.1')
  await once(server,'listening')
  await fetch('http://127.0.0.1:'+server.address().port).then(r => r.text()).catch(() => {})
  server.closeAllConnections()
  server.close()
}`
  const {stdout,stderr} = await promisify(execFile)(process.execPath,['--input-type=module','-e',script])
  const notices = ['A request handler failed.','A response body failed.','A response could not be sent.']
    .map(what => what+' Pass report to nodeListener(handler, report) to receive the error.\n')
  assert.deepEqual([stdout,stderr],['',notices.join('')])
})
