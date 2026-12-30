export interface BatchSnapshot {
  run(argumentsJson?: string): Promise<unknown>
  runWith(name: string, argumentsJson?: string): Promise<unknown>
  release(): Promise<void>
}
export interface BatchWorker {
  /** Use paged to trade additional exchanges for smaller transfers of compact JSON records. */
  prepare(name: string, rowsJson: string, transfer?: 'whole' | 'paged'): Promise<BatchSnapshot>
  /** One JSON value per element. Supply the same abort signal to the source. */
  prepareRows(name: string, records: Iterable<string> | AsyncIterable<string>, signal?: { throwIfAborted(): void }): Promise<BatchSnapshot>
  /** One snapshot for global queries. Retains the validated rows of every page. */
  preparePages(name: string, partitions: Iterable<string> | AsyncIterable<string>, signal?: { throwIfAborted(): void }): Promise<BatchSnapshot>
  /** One independent result per page. Never use as a global sort. */
  chunks(name: string, partitions: Iterable<string> | AsyncIterable<string>, argumentsJson?: string, signal?: { throwIfAborted(): void }): AsyncIterableIterator<unknown>
  close(): Promise<void>
}
export declare function createBatchWorker(file: string): BatchWorker
