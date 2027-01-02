// A fetch for tests. It answers from a function of a standard Request and
// opens no connection. An exception from that function is a network failure.
export function fakeFetch(respond) {
  return async (url,options) => {
    const request = new Request(url,options)
    // Use the caller's own signal. One derived by Request can be collected with it.
    const signal = options?.signal ?? request.signal
    signal.throwIfAborted()
    const aborted = Promise.withResolvers()
    const abort = () => aborted.reject(signal.reason)
    signal.addEventListener('abort',abort,{once:true})
    try {
      const response = await Promise.race([Promise.try(respond,request).catch(cause => {
        throw new TypeError('fetch failed',{cause})
      }),aborted.promise])
      // As with fetch, cancellation also interrupts a body that is being read.
      return new Response(response.body?.pipeThrough(new TransformStream(),{signal}),response)
    } finally { signal.removeEventListener('abort',abort) }
  }
}
