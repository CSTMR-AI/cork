import type { AsyncDatabaseAdapter } from '../compiler/runtime.js'

export interface FakeStore extends AsyncDatabaseAdapter {
  /** Connections in use and calls waiting for one. */
  stats(): { readonly size: number; readonly active: number; readonly waiting: number }
}
export declare function asyncStore(options?: { readonly size?: number }): FakeStore
