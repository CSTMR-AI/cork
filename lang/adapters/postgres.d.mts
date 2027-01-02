import type { PostgresOptions, PostgresStore } from './pg.mjs'

export type { PostgresOptions, PostgresStore }
/** Accepts the client that postgres() returns. The application creates, configures and ends it. */
export declare function postgresStore(sql: { reserve(): PromiseLike<object>, options: object }, options?: PostgresOptions): PostgresStore
