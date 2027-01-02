// Connect a function from a standard Request to a Response to a Node server.
import { STATUS_CODES } from 'node:http'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

const plain = status => new Response(STATUS_CODES[status],{status})
// A standard Request cannot carry these methods.
const unsupported = new Set(['CONNECT','TRACE','TRACK'])

// An error can quote private data, so the default says only what kind of step failed.
const notice = what => console.error(what+' Pass report to nodeListener(handler, report) to receive the error.')

export function nodeListener(handler,report) {
  if (typeof handler !== 'function') throw new TypeError('expected a handler function')
  if (report !== undefined && typeof report !== 'function') throw new TypeError('expected report to be a function')
  return async (req,res) => {
    const client = new AbortController()
    res.once('close',() => { if (!res.writableFinished) client.abort() })
    // Once the client has left, an error is usually its broken upload or download.
    const fail = what => error => {
      const tell = report ?? (() => notice(what))
      if (!req.socket.destroyed) Promise.try(tell,{kind:'defect',error}).catch(() => {})
    }
    let response
    try { response = await answer(handler,req,client.signal) }
    catch (error) {
      fail('A request handler failed.')(error)
      response = plain(500)
    }
    if (res.destroyed) return
    try { await send(response,req,res,fail) }
    catch (error) {
      fail('A response could not be sent.')(error)
      res.destroy()
    }
  }
}

function answer(handler,req,signal) {
  if (unsupported.has(req.method)) return plain(501)
  // Take the path only. The client controls the Host header, so the URL of the
  // Request always names localhost.
  if (!req.url.startsWith('/')) return plain(400)
  const headers = new Headers()
  for (let i=0;i<req.rawHeaders.length;i+=2) headers.append(req.rawHeaders[i],req.rawHeaders[i+1])
  const body = hasBody(req)
  if (body && ['GET','HEAD'].includes(req.method)) return plain(400)
  return handler(new Request('http://localhost'+req.url,
    {method:req.method,headers,signal,...(body && {body:upload(req),duplex:'half'})}))
}

const hasBody = ({headers}) => 'transfer-encoding' in headers || Number(headers['content-length']) > 0

// Cancelling this stream only pauses the request. A stream made by Node would
// destroy the socket, and the answer with it.
function upload(req) {
  let chunk, end, fail
  const stop = () => { req.pause(); req.off('data',chunk).off('end',end) }
  return new ReadableStream({
    start(controller) {
      chunk = data => { controller.enqueue(data); if (controller.desiredSize <= 0) req.pause() }
      end = () => controller.close()
      fail = error => { stop(); controller.error(error) }
      req.on('data',chunk).on('end',end).on('error',fail).pause()
    },
    pull() { req.resume() },
    cancel:stop
  })
}

async function send(response,req,res,fail) {
  res.statusCode = response.status
  for (const [name,value] of response.headers) res.appendHeader(name,value)
  // Do not read the rest of an upload that was answered early.
  if (hasBody(req) && !req.complete) res.setHeader('connection','close')
  if (response.body && req.method !== 'HEAD') {
    // Report now, because a failed pipeline closes the connection before it rejects.
    return pipeline(Readable.fromWeb(response.body).once('error',fail('A response body failed.')),res)
  }
  await response.body?.cancel()
  res.end()
}
