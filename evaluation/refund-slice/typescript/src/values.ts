// The only module that creates these types. Lint refuses type assertions elsewhere.
declare const brand: unique symbol
export type Amount = number & { readonly [brand]: 'Amount' }
export type RequestKey = string & { readonly [brand]: 'RequestKey' }

export interface RefundRequest {
  readonly key: RequestKey
  readonly amount: Amount
}

export class InvalidRequest extends Error {}

export function parseAmount(value: unknown): Amount {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0)
    throw new InvalidRequest('amount must be a positive whole number')
  return value as Amount
}

function parseKey(value: unknown): RequestKey {
  if (typeof value !== 'string' || value.length === 0 || value.length > 255)
    throw new InvalidRequest('key must be 1 to 255 characters')
  return value as RequestKey
}

export function parseRequest(input: unknown): RefundRequest {
  if (typeof input !== 'object' || input === null || !('key' in input) || !('amount' in input))
    throw new InvalidRequest('expected a key and an amount')
  return Object.freeze({ key: parseKey(input.key), amount: parseAmount(input.amount) })
}
