import { isDeepStrictEqual } from 'node:util'
import { appendAll } from './arrays.mjs'
import { resolved } from './resolved.mjs'
import { parse, sourceTree } from './parser.mjs'
import { layout, tokenize, reserved } from './source.mjs'

function flatten(node, into) {
  if (!node.children) into.push(node)
  else for (const child of node.children) flatten(child,into)
}

function gap(prev, next) {
  const p = prev.text, s = next.text
  if (next.kind === 'comment') return ' '
  if ([',',')',']','.'].includes(s) || ['(','[','.','?','..'].includes(p)) return ''
  if (s === ':' && !next.signature) return ''
  if (p === '-' && prev.prefix) return ''
  if (s === '(' && (/^[a-zA-Z]/.test(p) && (!prev.keyword || prev.field) || [')',']','}'].includes(p))) return ''
  return ' '
}

function moduleIndents(tokens) {
  const indents = new Map(), stack = []
  let modules = 0
  for (const t of tokens) {
    if (t.kind !== 'token') continue
    const s = t.text
    if (['(','[','{'].includes(s)) stack.push(s)
    else if ([')',']','}'].includes(s)) stack.pop()
    else if (!t.field && s === 'do' && !t.marker) stack.push('do')
    else if (!t.field && s === 'cleanup') {
      if (stack.at(-1) === 'do') stack.pop()
    } else if (!t.field && s === 'module') {
      const nested = modules++ > 0
      const open = {kind:'module',nested,token:t}
      stack.push(open)
      if (nested) indents.set(t,true)
    } else if (!t.field && s === 'end') {
      const open = stack.pop()
      if (open?.kind === 'module' && !open.nested) indents.set(open.token,true)
    }
  }
  return indents
}

function render(tokens, depth) {
  return '  '.repeat(depth) + tokens.map((t,i) => (i ? gap(tokens[i-1],t) : '') + t.text).join('')
}

// Width decisions are made on a complete logical line. Splitting into
// smaller groups allows the same rule to apply recursively to each element.
function wrap(tokens, depth, clauses = true) {
  const line = render(tokens,depth)
  if ([...line].length <= 100) return [line]
  const indexes = words => tokens.flatMap((t,i) => i && words.includes(t.text) && !t.field ? [i] : [])
  function split(points) {
    return [0,...points].flatMap((start,i) =>
      wrap(tokens.slice(start,points[i]),depth + Number(i > 0),false))
  }
  // Export bounds belong to their list entries. Only signature clauses
  // can be split independently of the surrounding group.
  if (clauses && tokens.some(t => t.signature)) {
    const clausesAt = indexes(['given','needs','fails'])
    if (clausesAt.length) return split(clausesAt)
  }
  for (let i = 0; i < tokens.length; i++) {
    if (!['(','[','{'].includes(tokens[i].text)) continue
    let level = 1
    const starts = [i+1]
    for (let j = i+1; j < tokens.length; j++) {
      const s = tokens[j].text
      if (['(','[','{'].includes(s)) level++
      if ([')',']','}'].includes(s)) level--
      if (level === 1 && s === ',') starts.push(j+1)
      if (level === 0) {
        if (j === i+1 || tokens[i+1].text === '..') break
        return [render(tokens.slice(0,i+1),depth),
          ...starts.flatMap((k,n) => wrap(tokens.slice(k,starts[n+1] || j),depth+1)),
          ...wrap(tokens.slice(j),depth,false)]
      }
    }
  }
  const breaks = indexes(['else'])
  if (breaks.length && [...render(tokens.slice(0,breaks[0]),depth)].length <= 100) return split(breaks)
  const both = indexes(['then','else'])
  return both.length ? split(both) : [line]
}


export function format(source) {
  const tree = sourceTree(source)
  if (tree.diagnostic) throw new SyntaxError(tree.diagnostic)
  const raw = []
  flatten(tree,raw)
  const boundaries = new Set(layout(tokenize(source)).filter(t => t.text === '\n').map(t => t.index))
  const blank = new Set()
  function markBlank(items) {
    items.forEach((d,i) => {
      const prev = items[i-1]
      if (!prev || (d.kind === 'module' && prev.kind === 'module') ||
        (['import','uses'].includes(d.kind) && ['module','import','uses'].includes(prev.kind)) ||
        (d.kind === 'eq' && prev.id === d.id && ['sig','eq'].includes(prev.kind))) return
      let k = d.index
      for (let j = k-1; j >= 0 && raw[j].kind !== 'token'; j--) {
        if (raw[j].kind === 'comment' && raw[j].line !== raw.slice(0,j).findLast(t => t.kind === 'token')?.line) k = j
      }
      blank.add(k)
    })
    for (const d of items) if (d.items) markBlank(d.items)
  }
  markBlank(tree.items)
  const indents = moduleIndents(raw)
  const result = []
  let depth = 0, extra = 0, line = [], previous, separated = false
  let pendingModule
  const brackets = [0]
  function flush() {
    if (line.length) appendAll(result,wrap(line,depth+extra))
    line = []
  }
  for (const t of raw) {
    if (t.kind === 'space') continue
    if (t.kind === 'newline') {
      if (boundaries.has(t.index)) {
        flush()
        extra = 0
        separated = true
        if (pendingModule) {
          if (indents.has(pendingModule)) { brackets.push(0); depth++ }
          pendingModule = null
        }
      }
      continue
    }
    if (blank.has(t.index)) {
      flush()
      extra = 0
      separated = true
      if (result.at(-1) !== '') result.push('')
    }
    if (t.kind === 'comment') {
      if (previous?.line === t.line && previous.text === 'do' && !previous.marker && !previous.field) {
        result[result.length-1] += ' ' + t.text
        continue
      }
      if (previous?.line !== t.line) flush()
      line.push(t)
      flush()
      if (!separated && previous && previous.text !== 'do') extra = 1
      continue
    }
    const s = t.text
    if (!t.field && (s === 'end' || s === 'cleanup')) {
      if (pendingModule) {
        flush()
        if (indents.has(pendingModule)) { brackets.push(0); depth++ }
        pendingModule = null
      }
      flush()
      depth--
      brackets.pop()
      extra = 0
    }
    if (s === '|>' && brackets.at(-1) === 0) { flush(); extra = 1 }
    if (['(','[','{'].includes(s)) brackets[brackets.length-1]++
    if ([')',']','}'].includes(s)) brackets[brackets.length-1]--
    t.keyword = reserved.has(s) && !['end','retry','attempts'].includes(s)
    if (s === '(' && line.at(-2)?.text === 'import') previous.keyword = true
    if (s === 'module' && !t.field) pendingModule = t
    line.push(t)
    if (s === 'do' && !t.marker && !t.field) {
      flush()
      brackets.push(0)
      depth++
      extra = 0
    }
    previous = t
    separated = false
  }
  flush()
  return result.length ? result.join('\n') + '\n' : ''
}

// Editor and in-place formatting are allowed only after a lossless syntax and
// comment check. A second format prevents oscillating edits on every save.
export function checkedFormat(source) {
  const result = format(source)
  if (source === result) return result
  const comments = text=>tokenize(text).filter(t=>t.kind === 'comment').map(t=>t.text)
  if (format(result) !== result || !isDeepStrictEqual(resolved(parse(source)),resolved(parse(result))) ||
    !isDeepStrictEqual(comments(source),comments(result))) throw new Error('formatting changed syntax or comments')
  return result
}
