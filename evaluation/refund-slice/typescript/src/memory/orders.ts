// Owns the order transaction rows.
import type { OrderTransactions } from '../ports.ts'

export function memoryOrders(): OrderTransactions & {
  snapshot: () => Record<string, number>
  failNextWrite: () => void
} {
  const rows = new Map<string, number>()
  let failing = false
  return {
    has: refund => Promise.resolve(rows.has(refund.key)),
    add: refund => {
      if (failing) {
        failing = false
        return Promise.reject(new Error('order write failed'))
      }
      if (rows.has(refund.key)) return Promise.reject(new Error('order row exists'))
      rows.set(refund.key, -Number(refund.amount))
      return Promise.resolve()
    },
    snapshot: () => Object.fromEntries(rows),
    failNextWrite: () => { failing = true },
  }
}
