import type { AsyncDatabaseAdapter } from '../compiler/runtime.js'

export interface FakeStore extends AsyncDatabaseAdapter {
  /** Connections in use and calls waiting for one. */
  stats(): { readonly size: number; readonly active: number; readonly waiting: number }
  /** Hold every later operation until the returned function is called. */
  block(): () => void
  /** Resolve once an operation is held by block(). */
  blocked(): Promise<void>
  /** Reject duplicate values in a table. */
  unique(table: string, constraint: string): void
  /** Lose the connection during the next commit, before or after it applies. */
  loseCommit(options: { readonly applied: boolean }): void
}
/** What the fake throws for the failures that a table can list. */
export declare class DatabaseError extends Error {
  constructor(databaseFailure: DatabaseError['databaseFailure'], message: string, fields?: { readonly constraint?: string })
  readonly databaseFailure: 'conflict' | 'unique' | 'unavailable' | 'unknown'
  readonly constraint?: string
}
export declare function asyncStore(options?: { readonly size?: number; readonly offline?: boolean }): FakeStore
