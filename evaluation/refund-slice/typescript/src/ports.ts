// What the refund operation may do with each neighbour. It owns none of them.
import type { ApprovedRefund, MovedRefund, RefundRow } from './policy.ts'

// Properties, not methods, so a wider parameter type cannot stand in for a narrower one.
export interface Provider {
  // Moves money at most once for each key.
  refund: (approval: ApprovedRefund) => Promise<void>
}

export interface RefundRows {
  list: () => Promise<readonly RefundRow[]>
  // Stores one reserved row before money moves. A second row for a key is an error.
  reserve: (approval: ApprovedRefund) => Promise<void>
  markMoved: (refund: MovedRefund) => Promise<void>
}

export interface OrderTransactions {
  has: (refund: MovedRefund) => Promise<boolean>
  // Takes a moved refund itself, so a row cannot record one that has not moved
  // or carry another request's amount.
  add: (refund: MovedRefund) => Promise<void>
}
