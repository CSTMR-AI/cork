export interface HttpClientRequest {
  readonly method: { readonly tag: 'Get' | 'Head' | 'Post' | 'Put' | 'Patch' | 'Delete' | 'Options'; readonly args: readonly [] }
  readonly url: string
  readonly headers: ReadonlyArray<readonly [string, string]>
  readonly body: { readonly tag: 'Some'; readonly args: readonly [string] } | { readonly tag: 'None'; readonly args: readonly [] }
}
export type HttpClientOutcome =
  | { readonly tag: 'Received'; readonly args: readonly [{ readonly status: number; readonly body: string }] }
  | { readonly tag: 'Unreachable' | 'Malformed' | 'Refused'; readonly args: readonly [string] }
export interface HttpClientHost {
  readonly exchange: (request: HttpClientRequest, signal: AbortSignal) => Promise<HttpClientOutcome>
}
export interface HttpClientOptions {
  /** Exact origins the program may contact, such as https://api.example.com. Redirects follow the same list. */
  readonly origins: readonly string[]
  /** Largest response body in bytes after decompression. Defaults to 10 MiB. */
  readonly maxBytes?: number
  /** Replaces the built-in fetch, for example with fakeFetch in a test. */
  readonly fetch?: typeof globalThis.fetch
}
/** Supply the result as the http_client callback group of an application that uses HttpFetch.network. */
export declare function httpClient(options: HttpClientOptions): HttpClientHost
