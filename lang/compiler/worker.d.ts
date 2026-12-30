export interface BatchSnapshot {
  run(argumentsJson?: string): Promise<unknown>
  runWith(name: string, argumentsJson?: string): Promise<unknown>
  release(): Promise<void>
}
export interface BatchWorker {
  prepare(name: string, rowsJson: string): Promise<BatchSnapshot>
  chunks(name: string, partitions: Iterable<string> | AsyncIterable<string>, argumentsJson?: string): AsyncIterableIterator<unknown>
  close(): Promise<void>
}
export declare function createBatchWorker(file: string): BatchWorker
