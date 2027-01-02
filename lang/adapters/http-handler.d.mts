export interface Incoming {
  readonly method: { readonly tag: 'Get' | 'Head' | 'Post' | 'Put' | 'Patch' | 'Delete' | 'Options'; readonly args: readonly [] }
  /** Decoded segments. They can contain a slash or "..", so they are not safe file paths. */
  readonly path: readonly string[]
  readonly query: ReadonlyArray<readonly [string, string]>
  readonly headers: ReadonlyArray<readonly [string, string]>
  readonly body: string
}
export interface Reply {
  readonly status: bigint
  readonly headers: ReadonlyArray<readonly [string, string]>
  readonly body: string
}
export interface HandlerOptions {
  /** Call the Cork function. One that can still fail does not fit this type, so map its failures in Cork. */
  readonly handle: (incoming: Incoming, signal: AbortSignal) =>
    Promise<{ readonly tag: 'Ok'; readonly args: readonly [Reply] }>
  /** Receives the cause of every 500. It can contain private data. */
  readonly report: (problem: { readonly kind: 'defect' | 'failure'; readonly error: unknown }) => unknown
  /** Largest request body in bytes. Defaults to 1 MiB. */
  readonly maxBytes?: number
}
export declare function requestHandler(options: HandlerOptions): (request: Request) => Promise<Response>
