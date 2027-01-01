import { readFileSync } from 'node:fs'
import { parse } from './parser.mjs'

export const prelude = readFileSync(new URL('./prelude.crk',import.meta.url),'utf8')
export const baseArities = new Map(Object.entries({ Int:0, Decimal:0, Float:0, Bool:0, Text:0, Unit:0, Duration:0,
  Exit:0, List:1, Pair:2, Result:2, Maybe:1 }))

// Even a single-file graph needs distinct linker keys for declarations
// that shadow the implicit prelude, including its built-in types.
export const preludeNames = new Set([...baseArities.keys(),'Timeout','JsError','BadData','Js','None','Some',
  'Err','Ok','Completed','Failed','Cancelled','Crashed',
  ...parse(prelude).flatMap(d => [d.id,...(d.methods || []).map(m=>m.id)])])
