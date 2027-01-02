// The one place that decides whether money may move.
import type { Amount, RefundRequest, RequestKey } from './values.ts'

// Only this module can construct either class: neither is exported.
class Refund {
  readonly #key: RequestKey
  readonly #amount: Amount

  constructor(key: RequestKey, amount: Amount) {
    this.#key = key
    this.#amount = amount
  }

  get key(): RequestKey { return this.#key }
  get amount(): Amount { return this.#amount }
}

// Allowed to move. The money may or may not have moved yet.
class ApprovedRefund extends Refund { readonly #approved = true; get approved(): true { return this.#approved } }
// The provider has answered that the money moved.
class MovedRefund extends Refund { readonly #moved = true; get moved(): true { return this.#moved } }
export type { ApprovedRefund, MovedRefund }

export type RefundRow =
  | { readonly state: 'reserved'; readonly refund: ApprovedRefund }
  | { readonly state: 'moved'; readonly refund: MovedRefund }

// For the refund rows, once the provider has answered.
// For the operation alone, once the provider has answered. The lint rules hold others to that.
export const confirm = (approval: ApprovedRefund): MovedRefund =>
  new MovedRefund(approval.key, approval.amount)

export type Decision =
  | { readonly kind: 'reserve'; readonly approval: ApprovedRefund }
  | { readonly kind: 'ask_again'; readonly approval: ApprovedRefund }
  | { readonly kind: 'already_moved' }
  | { readonly kind: 'over_captured' }
  | { readonly kind: 'key_reused' }

// Every stored row counts against the captured amount, reserved or moved.
export function decide(
  request: RefundRequest,
  captured: Amount,
  rows: readonly RefundRow[],
): Decision {
  const earlier = rows.find(row => row.refund.key === request.key)
  if (earlier) {
    if (earlier.refund.amount !== request.amount) return { kind: 'key_reused' }
    return earlier.state === 'moved'
      ? { kind: 'already_moved' }
      : { kind: 'ask_again', approval: earlier.refund }
  }
  const refunded = rows.reduce((sum, row) => sum + row.refund.amount, 0)
  if (refunded + request.amount > captured) return { kind: 'over_captured' }
  return { kind: 'reserve', approval: new ApprovedRefund(request.key, request.amount) }
}
