import { confirm, decide } from './policy.ts'
import type { OrderTransactions, Provider, RefundRows } from './ports.ts'
import { parseRequest, type Amount, type RefundRequest } from './values.ts'

export type Outcome = 'ok' | 'over_captured' | 'key_reused' | 'interrupted'

export interface Dependencies {
  readonly captured: Amount
  readonly provider: Provider
  readonly refunds: RefundRows
  readonly orders: OrderTransactions
}

// One of these serves one payment. Requests run one at a time, so two cannot
// both pass the captured amount check. This holds within one process only.
export function refundOperation(deps: Dependencies): (input: unknown) => Promise<Outcome> {
  let queue: Promise<unknown> = Promise.resolve()
  return async input => {
    const request = parseRequest(input)
    const result = queue.then(() => run(deps, request))
    queue = result.catch(() => undefined)
    return result
  }
}

async function run(
  { captured, provider, refunds, orders }: Dependencies,
  request: RefundRequest,
): Promise<Outcome> {
  const decision = decide(request, captured, await refunds.list())
  if (decision.kind === 'over_captured' || decision.kind === 'key_reused') return decision.kind
  try {
    // The row is stored before the provider is called, so a stop at any later
    // point leaves the amount reserved.
    if (decision.kind === 'reserve') await refunds.reserve(decision.approval)
    if (decision.kind !== 'already_moved') {
      await provider.refund(decision.approval)
      await refunds.markMoved(confirm(decision.approval))
    }
    // Record every moved refund the order is missing, each from its own row.
    // A reserved one stays open until its own request is retried.
    for (const row of await refunds.list())
      if (row.state === 'moved' && !await orders.has(row.refund)) await orders.add(row.refund)
  } catch {
    return 'interrupted'
  }
  return 'ok'
}
