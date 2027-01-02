import { readFileSync } from 'node:fs'
import { parse } from './parser.mjs'
import { tokenize } from './source.mjs'

export const prelude = readFileSync(new URL('./prelude.crk',import.meta.url),'utf8')
export const baseArities = new Map(Object.entries({ Int:0, Decimal:0, Float:0, Bool:0, Text:0, Unit:0, Duration:0,
  Exit:0, List:1, Pair:2, Result:2, Maybe:1 }))

// Even a single-file graph needs distinct linker keys for declarations
// that shadow the implicit prelude, including its built-in types.
export const preludeNames = new Set([...baseArities.keys(),'Timeout','JsError','BadData','Js','None','Some',
  'Err','Ok','Completed','Failed','Cancelled','Crashed',
  ...parse(prelude).flatMap(d => [d.id,...(d.methods || []).map(m=>m.id)])])

// Random joined the prelude after programs could already use its names.
export const randomNames = new Set(['Random','InvalidRange','int','uuid','short_id'])
export const earlierPreludeNames = new Set([...preludeNames].filter(name => !randomNames.has(name)))

// A use is `Random.` or Random in a needs list. A program's own service of
// that name is another service.
export function usesRandom(root,source) {
  if (root.decls.some(d => d.kind === 'service' && d.id === 'Random')) return false
  const words = tokenize(source).filter(t => t.kind === 'token').map(t => t.text)
  return words.some((word,i) => {
    if (word === 'Random') return words[i+1] === '.'
    if (word !== 'needs') return false
    for (let n = i+1; /^[A-Z]/.test(words[n]); n += 2) {
      if (words[n] === 'Random') return true
      if (words[n+1] !== ',') break
    }
    return false
  })
}
