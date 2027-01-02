import type { RequestListener } from 'node:http'

/**
 * Connect a handler to a Node server. The URL of each Request names localhost, whatever the Host header says.
 * report receives the original error when the handler or its response body fails. It can contain private data.
 * Without report, each failure prints one fixed line with no details.
 */
export declare function nodeListener(
  handler: (request: Request) => Response | Promise<Response>,
  report?: (problem: { readonly kind: 'defect'; readonly error: unknown }) => unknown
): RequestListener
