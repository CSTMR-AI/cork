import type { AsyncDatabaseAdapter } from '../compiler/runtime.js'

export interface PostgresOptions {
  /** Schema for Cork-managed rows and versions. Defaults to cork. */
  readonly schema?: string
  /** How often a blocked statement checks its client, in milliseconds. Defaults to 1000. Use 0 to omit it. */
  readonly connectionCheck?: number
}
export interface PostgresStore extends AsyncDatabaseAdapter {
  /** Create the schema and its two tables if they are missing. */
  setup(signal?: AbortSignal): Promise<void>
}
/** Accepts a pg.Pool. The application creates, configures and ends it. */
export declare function pgStore(pool: { connect(): Promise<object> }, options?: PostgresOptions): PostgresStore
