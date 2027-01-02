// Node's built-in fetch behind the "host:http_client" callback of HttpFetch.
// Failure reasons are fixed phrases or system error codes, because an original
// message can quote a URL, a header or part of a body.
const redirectLimit = 20
const redirectStatuses = new Set([301,302,303,307,308])
// These headers choose a virtual host or control the connection and framing.
const reservedHeaders = ['connection','content-length','expect','host','keep-alive','proxy-connection',
  'te','trailer','transfer-encoding','upgrade']
const bodyHeaders = ['content-encoding','content-language','content-location','content-type']
const crossOriginHeaders = new Set(['accept','accept-language','content-language','content-type'])

class Outcome extends Error {
  constructor(tag,reason) { super(reason); this.tag = tag }
}
const refuse = reason => { throw new Outcome('Refused',reason) }
const malformed = reason => { throw new Outcome('Malformed',reason) }

function allowedOrigin(text) {
  const url = URL.canParse(text) ? new URL(text) : undefined
  if (!['http:','https:'].includes(url?.protocol) || url.origin !== text)
    throw new TypeError('expected an http or https origin such as https://api.example.com')
  return text
}

export function httpClient({origins,maxBytes = 10*1024*1024,fetch = globalThis.fetch} = {}) {
  if (!Array.isArray(origins) || !origins.length) throw new TypeError('expected a nonempty list of allowed origins')
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new TypeError('expected a positive maxBytes')
  const allowed = new Set(origins.map(allowedOrigin))

  function permit(url) {
    if (url.username || url.password) refuse('URL contains credentials')
    if (!allowed.has(url.origin)) refuse('origin not allowed')
    return url
  }

  async function read(response) {
    const chunks = []
    let bytes = 0
    // Leaving the loop early cancels the stream and closes the connection.
    for await (const chunk of response.body ?? []) {
      bytes += chunk.length
      if (bytes > maxBytes) malformed('response too large')
      chunks.push(chunk)
    }
    try { return new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)) }
    catch { malformed('response is not UTF-8') }
  }

  async function send(request,signal) {
    let method = request.method.tag.toUpperCase()
    let [body] = request.body.args
    let headers = requestHeaders(request.headers)
    if (!URL.canParse(request.url)) refuse('invalid URL')
    let url = permit(new URL(request.url))
    if (body !== undefined && ['GET','HEAD'].includes(method)) refuse('GET and HEAD cannot have a body')
    for (let redirects = 0;;redirects++) {
      const response = await fetch(url,{method,headers,body,signal,redirect:'manual'})
      const location = response.headers.get('location')
      if (!redirectStatuses.has(response.status) || location === null)
        return {status:response.status,body:await read(response)}
      await response.body?.cancel()
      if (redirects === redirectLimit) malformed('too many redirects')
      if (!URL.canParse(location,url)) malformed('invalid redirect')
      const next = permit(new URL(location,url))
      if (response.status === 303 ? method !== 'HEAD' : response.status < 303 && method === 'POST') {
        method = 'GET'
        body = undefined
        for (const name of bodyHeaders) headers.delete(name)
      }
      // Any other header may carry a credential meant only for the first origin.
      if (next.origin !== url.origin)
        headers = new Headers([...headers].filter(([name])=>crossOriginHeaders.has(name)))
      url = next
    }
  }

  return {
    async exchange(request,signal) {
      try { return {tag:'Received',args:[await send(request,signal)]} }
      catch (error) {
        if (signal.aborted) throw error
        const {tag,message} = error instanceof Outcome ? error : classify(error)
        return {tag,args:[message]}
      }
    }
  }
}

function requestHeaders(pairs) {
  let headers
  try { headers = new Headers(pairs) }
  catch { refuse('invalid header') }
  if (reservedHeaders.some(name=>headers.has(name))) refuse('header not allowed')
  return headers
}

// fetch rejects with a TypeError whose cause identifies the parser, the
// decompressor, or the system call that failed.
function classify(error) {
  const code = typeof error?.cause?.code === 'string' ? error.cause.code : ''
  // Some bad responses have no code of their own, only a fixed undici message.
  if (error?.cause?.name === 'HTTPParserError' ||
      /^(HPE_|Z_|ZSTD_|ERR__ERROR_|UND_ERR_RES_|UND_ERR_HEADERS_OVERFLOW$)/.test(code) ||
      /^(bad response$|bad upgrade$|too many content-encodings )/.test(error?.cause?.message))
    return new Outcome('Malformed','invalid HTTP response')
  return new Outcome('Unreachable',/^[A-Z][A-Z0-9_]*$/.test(code) ? code : 'network error')
}
