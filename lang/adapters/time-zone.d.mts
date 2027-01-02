import type { Locale } from 'date-fns'

/** Offset of a zone from UTC in seconds, or undefined for an unknown zone. */
export type Offsets = (zone: string, instant: number) => number | undefined
export declare function intlOffsets(): Offsets
export declare function timeZones(options?: { locales?: Record<string, Locale>; offsets?: Offsets }): {
  to_zone(instant: bigint, zone: string): any
  resolve(local: any, zone: string): any
  format(instant: bigint, zone: string, locale: string, shape: any): any
}
