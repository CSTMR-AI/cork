export interface BatchSnapshot {
  run(argumentsJson?: string): Promise<unknown>
  runWith(name: string, argumentsJson?: string): Promise<unknown>
  release(): Promise<void>
}
export interface BatchWorker {
  prepare(name: string, rowsJson: string): Promise<BatchSnapshot>
  close(): Promise<void>
}
export declare function createBatchWorker(file: string): BatchWorker
