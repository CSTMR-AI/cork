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

// Resolved trees contain plain records, dense arrays and primitives.
// Compare pairs, since sharing on one side need not occur on the other.
export function sameTree(left,right) {
  const seen = new Map(), work = [left,right]
  while (work.length) {
    const b = work.pop(), a = work.pop()
    if (Object.is(a,b)) continue
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object' ||
        Array.isArray(a) !== Array.isArray(b) || (Array.isArray(a) && a.length !== b.length)) return false
    // Record the pair before descending to break cycles. Only a node
    // shared across distinct counterparts needs a set of its own.
    const previous = seen.get(a)
    if (previous === b) continue
    if (previous === undefined) seen.set(a,b)
    else if (previous instanceof Set) {
      if (previous.has(b)) continue
      previous.add(b)
    } else seen.set(a,new Set([previous,b]))
    const keys = Object.keys(a)
    if (keys.length !== Object.keys(b).length) return false
    for (const key of keys) {
      if (!Object.hasOwn(b,key)) return false
      work.push(a[key],b[key])
    }
  }
  return true
}

// The CLI formats, parses and re-formats JSON for the command envelope.
// Budget for those copies and the parsed objects as well as the string
// limit. Measure each distinct proof once. Its size at indentation n is
// size + n * lines, even if two paths reach it at different depths.
function printableEvidence(roots) {
  const sizes = new Map(), repeated = new Set()
  function* measure(node) {
    if (sizes.has(node)) {
      repeated.add(node)
      return sizes.get(node)
    }
    const children = node.dependencies
    const text = JSON.stringify(children ? {...node,dependencies:[]} : node,null,2)
    let size = text.length, lines = text.split('\n').length
    if (children?.length) {
      // Expand [] into one entry per child plus the indented closing line.
      size += 2*children.length+2
      lines++
      for (const child of children) {
        const part = yield [child]
        size += part.size+4*part.lines
        lines += part.lines
      }
    }
    const measured = {size,lines}
    sizes.set(node,measured)
    return measured
  }
  let total = 0
  for (const root of roots) {
    const {size,lines} = evaluateGoals(measure,root)
    total += size+4*lines
  }
  if (!repeated.size) return roots
  const {heap_size_limit} = process.getBuiltinModule('node:v8').getHeapStatistics()
  const {MAX_STRING_LENGTH} = process.getBuiltinModule('node:buffer').constants
  // Allow eight bytes per code unit for the two UTF-16 strings, the
  // parsed tree and working space. This is a budget, not an allocation.
  if (total < Math.min(MAX_STRING_LENGTH,heap_size_limit/8)) return roots

  // Number the first occurrence in dependency order. Keep both field
  // positions and every fact, including given and recursive leaves.
  const ids = new Map()
  function* copy(node) {
    if (ids.has(node)) return {key:node.key,proofRef:ids.get(node)}
    const result = {...node}
    if (repeated.has(node)) {
      result.proofId = ids.size
      ids.set(node,result.proofId)
    }
    if (node.dependencies) {
      result.dependencies = []
      for (const child of node.dependencies) result.dependencies.push(yield [child])
    }
    return result
  }
  return roots.map(root=>evaluateGoals(copy,root))
}

export function checkJSON(report) {
  return reportJSON(report.evidence ? {...report,evidence:printableEvidence(report.evidence)} : report)
}

// Even an iteratively built proof can exceed the native JSON writer's stack.
// Preserve ordinary formatting and fall back to compact JSON for deep reports.
// Reports contain only plain records, arrays and JSON primitives.
export function reportJSON(report) {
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
