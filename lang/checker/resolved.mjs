import { show, evaluateGoals } from './types.mjs'

// Keep source spellings for the printer, but leave token offsets, trivia,
// grouping and inference variables outside the serializable checked tree.
const trivia = new Set(['line','column','index','start','end','fieldToken','marker','signature',
  'grouped','prefix','keyword','arity','link','lower','upper'])
export function resolved(items,graph) {
  const display = graph?.display || (s => s)
  // Proofs can be deep and share completed subgoals. Allocate each copy
  // once and fill its children from the queue.
  const copies = new Map(), work = []
  function copy(value) {
    if (!value || typeof value !== 'object') return value
    if (!copies.has(value)) {
      copies.set(value,Array.isArray(value) ? [] : {})
      work.push(value)
    }
    return copies.get(value)
  }
  const result = copy(items)
  for (const value of work) {
    const node = copies.get(value)
    if (Array.isArray(value)) {
      for (const item of value) node.push(copy(item))
      continue
    }
    for (const [k,v] of Object.entries(value)) {
      if (trivia.has(k) || v === undefined) continue
      if ((k === 'id' && value.kind === 'call') || (k === 'label' && v === null)) continue
      if (k === 'text' && value.kind !== 'literal' && value.name !== 'Pair') continue
      if (k === 'field' && typeof v === 'boolean') continue
      if (k === 'kind' && v === 'token') continue
      if (k === 'inferred') node.inferred = display(show(v))
      else if (k === 'effects') node.effects = { needs:[...v.needs].sort().map(display), fails:[...v.fails].sort().map(display) }
      else node[k] = copy(graph?.spelling.get(value)?.[k] ?? v)
    }
  }
  return result
}

// Even an iteratively built proof can exceed the native JSON writer's stack.
// Preserve ordinary formatting and fall back to compact JSON for deep reports.
// Check reports contain only plain records, arrays and JSON primitives.
export function checkJSON(report) {
  try {
    return JSON.stringify(report,null,2)
  } catch (e) {
    if (!(e instanceof RangeError)) throw e
  }
  const tokens = []
  function* write(value) {
    if (value === null || typeof value !== 'object') {
      tokens.push(JSON.stringify(value) ?? 'null')
      return
    }
    const array = Array.isArray(value)
    tokens.push(array ? '[' : '{')
    let first = true
    for (const [key,child] of Object.entries(value)) {
      if (!array && child === undefined) continue
      if (!first) tokens.push(',')
      first = false
      if (!array) tokens.push(JSON.stringify(key),':')
      yield [child]
    }
    tokens.push(array ? ']' : '}')
  }
  evaluateGoals(write,report)
  return tokens.join('')
}
