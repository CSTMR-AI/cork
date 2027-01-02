// Owns the refund rows.
import { moved, type RefundRow } from '../policy.ts'
import type { RefundRows } from '../ports.ts'

export function memoryRefunds(): RefundRows & { snapshot(): Record<string, number> } {
  const rows = new Map<string, RefundRow>()
  return {
    list: () => Promise.resolve([...rows.values()]),
    reserve: approval => {
      if (rows.has(approval.key)) return Promise.reject(new Error('refund row exists'))
      rows.set(approval.key, { state: 'reserved', refund: approval })
      return Promise.resolve()
    },
    markMoved: approval => {
      rows.set(approval.key, { state: 'moved', refund: moved(approval) })
      return Promise.resolve()
    },
    snapshot: () => Object.fromEntries([...rows].map(([key, row]) => [key, row.refund.amount])),
  }
}
