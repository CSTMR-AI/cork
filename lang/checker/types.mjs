import { error } from './parser.mjs'

export const appliedType = (name, args) => ({ name, args })
export const type = (name, ...args) => appliedType(name,args)
export const fn = (params, result) => appliedType('Fn', [...params,result])
export const union = names => appliedType('Errors', [...new Set(names)].sort().map(n => type(n)))
export const members = t => t.args.map(x => x.name)
export const fresh = () => ({ name:'?', args:[], lower:new Set() })
// A constructor variable is shared by all applications of the same f.
// Its solution retains the fixed arguments, e.g. Result(_, Text).
export function resolve(t) {
  while (t.link) t = t.link
  if (t.head) {
    const head = resolve(t.head)
    if (head.name !== '?') return appliedType(head.name, [t.args[0],...head.args])
  }
  return t
}

// A goal yields the arguments of its next prerequisite and resumes with
// that result. Keep suspended goals on the heap, even for a long chain.
export function evaluateGoals(visit,...args) {
  const stack = [visit(...args)]
  let result
  while (stack.length) {
    const step = stack.at(-1).next(result)
    if (step.done) {
      result = step.value
      stack.pop()
    } else {
      stack.push(visit(...step.value))
      result = undefined
    }
  }
  return result
}

// Build a result from the resolved arguments first. A caller can reuse the
// memo for related roots while the solutions and substitutions stay fixed.
export function foldType(root,build,memo = new Map()) {
  const work = [root]
  while (work.length) {
    const current = work.pop()
    if (memo.has(current)) continue
    const t = resolve(current)
    if (t.args.some(a=>!memo.has(a))) {
      work.push(current)
      for (const a of t.args) if (!memo.has(a)) work.push(a)
    } else memo.set(current,build(t,t.args.map(a=>memo.get(a))))
  }
  return memo.get(root)
}

function render(t,args) {
  if (t.name === 'Fn') return '(' + args.slice(0,-1).join(', ') + ') -> ' + args.at(-1)
  return t.name + (args.length ? '(' + args.join(', ') + ')' : '')
}

export function show(t) {
  return foldType(t,render)
}

export function typePrinter() {
  const memo = new Map()
  return t=>foldType(t,render,memo)
}

export function instantiate(t, vars = new Map()) {
  if (/^[a-z]/.test(t.name)) {
    if (!vars.has(t.name)) vars.set(t.name, fresh())
    const head = vars.get(t.name)
    if (t.args.length) return { ...type('@',instantiate(t.args[0],vars)), head }
    return head
  }
  return appliedType(t.name, t.args.map(x => instantiate(x, vars)))
}

function occurs(v, t) {
  t = resolve(t)
  return v === t || (t.head && occurs(v,t.head)) || t.args.some(x => occurs(v, x))
}

// Bounds belong to an inference variable, never to a rigid signature variable.
// Keep them pending until invariant arguments have constrained the same slot.
function link(v, t, pos) {
  if (occurs(v, t)) error(pos, 'infinite type',
    {repair:'Trace where a type variable is used inside its own type. Separate the conflicting uses or introduce a named recursive data type.'})
  if (t.name === '?') {
    for (const n of v.lower) t.lower.add(n)
    if (v.upper) limit(t, v.upper)
  } else {
    if (v.lower.size) accept(union(v.lower), t, pos)
    if (v.upper) accept(t, union(v.upper), pos)
  }
  v.link = t
}

function limit(v, names) {
  v.upper = new Set([...names].filter(n => !v.upper || v.upper.has(n)))
}

export function accept(actual, expected, pos, exact = false) {
  if (!expected) return
  const a = resolve(actual), b = resolve(expected)
  if (a === b) return
  if (!exact && a.name === 'Errors' && b.name === '?') {
    for (const n of members(a)) b.lower.add(n)
    return
  }
  if (!exact && a.name === '?' && b.name === 'Errors') return limit(a, members(b))
  if (a.name === '?') return link(a, b, pos)
  if (b.name === '?') return link(b, a, pos)
  if (a.head || b.head) {
    const [app,concrete] = a.head ? [a,b] : [b,a]
    if (!concrete.args.length || ['Errors','Pair','Fn'].includes(concrete.name))
      error(pos,'expected a type with an open first argument, found ' + show(concrete))
    const head = concrete.head || appliedType(concrete.name,concrete.args.slice(1))
    accept(app.head,head,pos,true)
    accept(app.args[0],concrete.args[0],pos,true)
    return
  }
  if (!exact && a.name === 'Errors' && b.name === 'Errors' &&
      members(a).every(n => members(b).includes(n))) return
  if (a.name !== b.name || a.args.length !== b.args.length)
    error(pos, `expected ${show(b)}, found ${show(a)}`, {code:'TYPE_MISMATCH'})
  a.args.forEach((arg, i) => accept(arg, b.args[i], pos, true))
}

export function solve(root, pos, required = true) {
  const work = [root]
  while (work.length) {
    const t = resolve(work.pop())
    if (t.name === '?') {
      const names = t.lower.size ? t.lower : t.upper
      if (names?.size) link(t, union(names), pos)
      else if (required) error(pos, 'ambiguous type')
      continue
    }
    if (t.head && required) error(pos,'ambiguous type constructor')
    for (let i=t.args.length-1;i>=0;i--) work.push(t.args[i])
  }
  return resolve(root)
}

export function substitute(t, vars) {
  return foldType(t,(part,args)=>vars.get(part.name) ?? (args.length ? appliedType(part.name,args) : part))
}

// Errors contain member names, not type arguments. Constraints can also
// mention unresolved members, which are diagnosed by ordinary validation.
export function errorFields(t,errors,seen) {
  const fields = []
  for (const member of t.args) {
    const payload = errors.get(member.name)
    if (!payload || member.args.length || seen.has(payload)) continue
    seen.add(payload)
    for (const field of payload) fields.push(field)
  }
  return fields
}

// Walk declaration bodies once, but inspect every occurrence's arguments:
// Box(Int) and Box(Secret) have the same body and different transparency.
export function* payloadTypes(root,data,errors,seen) {
  const work = [root]
  for (const t of work) {
    if (t.name === 'Errors') {
      const before = seen.size
      for (const field of errorFields(t,errors,seen)) work.push(field)
      yield {t,recursive:seen.size === before}
      continue
    }
    for (const arg of t.args) work.push(arg)
    const decl = data.get(t.name)
    yield {t,recursive:seen.has(decl)}
    if (!decl || seen.has(decl)) continue
    seen.add(decl)
    const fields = decl.fields?.map(f=>f.value) || decl.constructors.flatMap(c=>c.args)
    for (const field of fields) work.push(field)
  }
}
