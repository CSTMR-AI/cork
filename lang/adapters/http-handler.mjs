// Serve a Cork function from Incoming to Reply as a function from a standard
// Request to a Response. Answers made here carry only a status phrase.
import { STATUS_CODES, validateHeaderValue } from 'node:http'
import { readText, reservedHeaders } from './http-shared.mjs'

const methods = new Map(['Get','Head','Post','Put','Patch','Delete','Options'].map(tag => [tag.toUpperCase(),tag]))
const bodyless = new Set([204,205,304])

class Rejected extends Error {
  constructor(status) { super(STATUS_CODES[status]); this.status = status }
}
const reject = status => { throw new Rejected(status) }
const plain = status => new Response(STATUS_CODES[status] ?? '',{status})

export function requestHandler({handle,report,maxBytes = 1024*1024} = {}) {
  if (typeof handle !== 'function') throw new TypeError('expected a handle function')
  if (typeof report !== 'function') throw new TypeError('expected a report function for failures that reach no client')
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new TypeError('expected a positive maxBytes')

  // Reporting is for the operator. Its own errors must not reach the client,
  // and a rejected promise must not end the process.
  function serverError(kind,error) {
    Promise.try(report,{kind,error}).catch(() => {})
    return plain(500)
  }

  async function respond(request) {
    const {signal} = request
    try {
      const incoming = await decode(request,maxBytes).catch(error => {
        if (!signal.aborted || error instanceof Rejected) throw error
      })
      // Nobody receives this answer. It only ends the exchange for the server.
      if (signal.aborted) return plain(499)
      const {tag,args:[value]} = await handle(incoming,signal)
      return tag === 'Ok' ? encode(value) : serverError('failure',value)
    } catch (error) {
      if (error instanceof Rejected) return plain(error.status)
      // Names work across separately generated runtimes, where instanceof does not.
      if (error?.name === 'CrkCancelled') return plain(signal.aborted ? 499 : 503)
      if (error?.name === 'CrkStopped') return plain(503)
      return serverError('defect',error)
    }
  }

  // A HEAD request gets the status and headers alone, also for an error.
  return async request => {
    const response = await respond(request)
    return request.method === 'HEAD' ? new Response(null,response) : response
  }
}

async function decode(request,maxBytes) {
  const {headers} = request, url = new URL(request.url)
  const method = methods.get(request.method) ?? reject(501)
  const path = url.pathname === '/' ? [] : url.pathname.slice(1).split('/').map(unescape)
  const query = url.search.slice(1).split('&').filter(Boolean).map(pair => {
    const [name,...value] = pair.replaceAll('+',' ').split('=')
    return [unescape(name),unescape(value.join('='))]
  })
  const charset = /;\s*charset\s*=\s*"?([^";\s]+)/i.exec(headers.get('content-type'))?.[1]
  if (charset && !/^utf-?8$/i.test(charset)) reject(415)
  if (!/^(identity)?$/i.test(headers.get('content-encoding') ?? '')) reject(415)
  if (Number(headers.get('content-length')) > maxBytes) reject(413)
  // A standard body does not end when its request is aborted, so stop reading here.
  const stream = request.body?.pipeThrough(new TransformStream(),{signal:request.signal})
  const body = await readText(stream,maxBytes,() => reject(413),() => reject(400))
  return {method:{tag:method,args:[]},path,query,headers:[...headers],body}
}
function unescape(text) {
  try { return decodeURIComponent(text) }
  catch { reject(400) }
}

// Build the whole Response before returning it, so an invalid reply sends nothing.
// Response and Headers accept more than HTTP can carry, so check what they get.
function encode(reply) {
  // A Response would keep only the low bits of a large number.
  if (typeof reply.status !== 'bigint' || reply.status < 200n || reply.status > 599n)
    throw new TypeError('reply status is not from 200 to 599')
  const status = Number(reply.status)
  const headers = new Headers(reply.headers)
  for (const [name,value] of headers) validateHeaderValue(name,value)
  const reserved = reservedHeaders.find(name => headers.has(name))
  if (reserved) throw new TypeError('reply sets the reserved header '+reserved)
  return new Response(bodyless.has(status) ? null : reply.body,{status,headers})
}
