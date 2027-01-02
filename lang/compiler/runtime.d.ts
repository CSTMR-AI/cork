export interface Options {
  readonly maxFrames?: number;
  readonly print?: (line: string) => void;
}
export declare class Failure extends Error {
  readonly value: { readonly tag: string; readonly args: readonly unknown[] };
}
export declare class FrameLimit extends Error {}
export declare function show(value: unknown): string;
export declare function equal(a: unknown, b: unknown): boolean;
declare const providerBrand: unique symbol;
export interface Provider<S extends string, N extends string = never, H = {}> {
  readonly [providerBrand]: [S, N, H];
}
export type Supply<S extends string> = { [K in S]: Provider<K, string> };
export type Dependencies<T> = T[keyof T] extends Provider<string, infer N> ? N : never;
export declare const real_clock: Provider<"Clock">;
export declare const real_console: Provider<"Console">;
export declare const real_random: Provider<"Random">;
export interface LogEntry {
  readonly level: "debug" | "info" | "warning" | "error";
  readonly module: string;
  readonly message: string;
  /** A sensitive value arrives as "[redacted]". A decimal arrives as text. */
  readonly fields: readonly {readonly name: string; readonly value: string | bigint | boolean}[];
}
export declare function log_sink(write: (entry: LogEntry) => void): Provider<"Logging.Log#host">;
export declare const real_log: Provider<"Logging.Log#host">;
/** For tests only. The values can be predicted from the seed. */
export declare function seeded_random(seed: number): Provider<"Random">;
export declare const real_js: Provider<"Js">;
export declare class CrkCancelled extends Error {}
export declare class CrkStopped extends Error {}
export declare class CrkDefect extends Error {}

export type Some<T> = { readonly tag: "Some"; readonly args: readonly [T] };
export type None = { readonly tag: "None"; readonly args: readonly [] };
export type Maybe<T> = Some<T> | None;
export type Ok<T> = { readonly tag: "Ok"; readonly args: readonly [T] };
export type Err<E> = { readonly tag: "Err"; readonly args: readonly [E] };
export type Result<T,E> = Ok<T> | Err<E>;
export declare const none: None;
export declare function some<T>(value: T): Some<T>;
export declare function fromNullable<T>(value: T | null | undefined): Maybe<NonNullable<T>>;
export declare function toNullable<T>(value: Maybe<T>): T | null;
export declare function ok<T>(value: T): Ok<T>;
export declare function err<E>(value: E): Err<E>;
export declare function unwrap<R extends Result<unknown, unknown>>(result: R): R extends Ok<infer T> ? T : never;
export declare class CrkFailure<E = unknown> extends Error {
  constructor(value: E);
  readonly value: E;
}
export declare function withApp<A extends { stop(): Promise<void> }, T>(
  application: A | Promise<A>, work: (app: A) => T | Promise<T>
): Promise<T>;
// AbortSignal where DOM or Node types declare it. Other consumers still compile.
export type CallSignal = typeof globalThis extends { AbortSignal: { prototype: infer S } } ? S :
  { readonly aborted: boolean; addEventListener(type: "abort", listener: () => void): void;
    removeEventListener(type: "abort", listener: () => void): void };
/** A view of the application whose calls are cancelled when the signal aborts. Other calls keep running. */
export declare function withSignal<A extends object & { readonly then?: never }>(application: A, signal: CallSignal): Omit<A, "stop" | "withHost">;
export type HostSlice<H> = { readonly [K in keyof H]?: Partial<H[K]> };
export type HostFrom<T> = T[keyof T] extends infer V ? V extends Provider<string, string, infer H> ? H : never : never;
export type HostOf<T> = (HostFrom<T> extends infer U ? U extends unknown ? (v: U) => void : never : never) extends
  (v: infer I) => void ? I : {};
export declare function toSafeNumber(value: bigint): number;
export type Decimal = { readonly units: bigint };
export declare function decimalFromString(text: string): Decimal;
export declare function decimalToString(value: Decimal): string;

export type DatabaseValue = bigint | boolean | string;
export interface DatabaseRows {
  read(table: string, id: bigint): DatabaseValue | undefined;
  write(table: string, id: bigint, value: DatabaseValue): void;
}
export interface DatabaseTransaction extends DatabaseRows {
  version(table: string): number;
  setVersion(table: string, version: number): void;
  commit(): void;
  rollback(): void;
}
export interface DatabaseAdapter extends DatabaseRows {
  begin(tables: readonly string[]): DatabaseTransaction;
}
export declare function database(adapter?: DatabaseAdapter): Provider<"Database">;
// AbortSignal where DOM or Node types declare it. Other consumers still compile.
export type DatabaseSignal = typeof globalThis extends { AbortSignal: { prototype: infer S } } ? S :
  { readonly aborted: boolean };
export interface AsyncDatabaseRows {
  read(table: string, id: bigint, signal: DatabaseSignal): Promise<DatabaseValue | undefined>;
  write(table: string, id: bigint, value: DatabaseValue, signal: DatabaseSignal): Promise<void>;
  version(table: string, signal: DatabaseSignal): Promise<number>;
}
export interface AsyncDatabaseTransaction extends AsyncDatabaseRows {
  setVersion(table: string, version: number, signal: DatabaseSignal): Promise<void>;
  commit(): Promise<void>;
  rollback(): Promise<void>;
}
export interface AsyncDatabaseAdapter extends AsyncDatabaseRows {
  begin(tables: readonly string[], options: { readonly migration: boolean },
    signal: DatabaseSignal): Promise<AsyncDatabaseTransaction>;
}
export declare function asyncDatabase(adapter: AsyncDatabaseAdapter): Provider<"Database">;
export declare function simulatedStore(): DatabaseAdapter;
