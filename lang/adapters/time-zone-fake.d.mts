import type { Offsets } from './time-zone.mjs'
export declare function fakeOffsets(zones: Record<string, { initial: number; changes?: [number, number][] }>): Offsets
