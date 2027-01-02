/** Build a fetch that answers from a function and opens no connection. A thrown error is a network failure. */
export declare function fakeFetch(respond: (request: Request) => Response | Promise<Response>): typeof globalThis.fetch
