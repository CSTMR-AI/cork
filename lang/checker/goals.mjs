import { foldType, resolve } from './types.mjs'

// A completed subtree can be reused if all its back edges close inside it.
// The active key decides when to stop descending. Law checks stop at the
// type name, so their memo key must also distinguish substituted arguments.
export function goalMemo() {
  const path = [], active = new Map(), finished = new Set()
  const memo = new Map(), byGoal = new Map()
  let revisiting = 0

  // Only arguments are substituted into prerequisites. A mark on the
  // goal itself is never inspected, but the same type used as an argument
  // must retain that mark. Intern arguments bottom up, including origins.
  const types = new Map(), folded = new Map()
  function argument(t) {
    return foldType(t,(part,args)=>{
      const shape = JSON.stringify([part.name,part.slots && [...part.slots].sort(),args])
      if (!types.has(shape)) types.set(shape,types.size)
      return types.get(shape)
    },folded)
  }

  // A closed proof never used a growing rule. Changing its incoming
  // origins can only matter if a new mark could trigger such a rule.
  // Only the declaring interface/type can inspect a particular slot.
  function origins(t) {
    const keys = new Set(), parts = new Set(t.args)
    for (const input of parts) {
      const part = resolve(input)
      for (const slot of part.slots || []) keys.add(slot.slice(0,slot.lastIndexOf('/')))
      for (const a of part.args) parts.add(a)
    }
    return keys
  }

  // If an earlier derivation visited a now-active goal (Tree vs List(Tree)),
  // its back edge would close in a different place. Check only the candidate
  // subtree, keeping independent descendants available on a cache miss.
  function reusable(entry,marks) {
    if (!revisiting && !marks?.size) return true
    const work = new Set([entry])
    for (const node of work) {
      if (active.has(node.goal) || marks?.has(node.key)) return false
      if (node.children) for (const child of node.children) work.add(child)
    }
    return true
  }

  function dependsOn(index) {
    const frame = path.at(-1)
    frame.earliest = Math.min(frame.earliest,index)
  }

  function use(entry) {
    const parent = path.at(-1)
    if (parent) {
      parent.children ??= new Set()
      parent.children.add(entry)
    }
    return entry.result
  }

  function enter(goal,id,t,details) {
    const cacheKey = JSON.stringify([id,t.name,t.args.map(argument)])
    const sibling = path.at(-1)?.local?.get(cacheKey)
    if (sibling) return use(sibling)
    const exact = memo.get(cacheKey)
    if (exact && reusable(exact)) return use(exact)
    // Evidence goals include the complete solved type, without origins.
    const other = details && byGoal.get(goal)
    if (!exact && other && reusable(other,origins(t))) {
      memo.set(cacheKey,other)
      return use(other)
    }
    if (finished.has(goal)) revisiting++
    if (goal !== null) active.set(goal,path.length)
    path.push({goal,cacheKey,earliest:path.length,...details})
  }

  function leave(result) {
    const {goal,key,cacheKey,earliest,children} = path.pop()
    if (goal !== null) {
      active.delete(goal)
      if (finished.has(goal)) revisiting--
      finished.add(goal)
    }
    const entry = {goal,key,children,result}
    if (earliest === path.length) {
      memo.set(cacheKey,entry)
      if (key) byGoal.set(goal,entry)
    } else if (path.length) {
      // Even proofs depending on an outer assumption are identical across
      // fields of the same parent. Discard these when that parent returns.
      const parent = path.at(-1)
      parent.local ??= new Map()
      parent.local.set(cacheKey,entry)
      dependsOn(earliest)
    }
    return use(entry)
  }

  return {path,active,enter,leave,dependsOn}
}
