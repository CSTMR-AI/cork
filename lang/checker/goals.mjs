import { foldType } from './types.mjs'

// A completed subtree can be reused if all its back edges close inside it.
// The active key decides when to stop descending. The memo key also includes
// substitutions (and, for evidence, the origins of parameter slots).
export function goalMemo() {
  const path = [], active = new Map(), finished = new Set()
  let memo = new Map()

  // Intern solved types bottom up. The printed type deliberately omits
  // slot origins, but even a mark deep inside a container can change
  // which recursive rule its proof must discharge. Keep those marks in
  // the memo key, independent of node sharing and slot insertion order.
  const types = new Map(), folded = new Map()
  function memoKey(id,t) {
    const index = foldType(t,(part,args)=>{
      const shape = JSON.stringify([part.name,part.slots && [...part.slots].sort(),args])
      if (!types.has(shape)) types.set(shape,types.size)
      return types.get(shape)
    },folded)
    return id+'/'+index
  }

  // Track the earliest ancestor needed by any descendant. A growing
  // rule belongs to its own scope and must never escape to the outer memo.
  function isolate() {
    dependsOn(-1)
    memo = new Map()
  }

  function dependsOn(index) {
    const frame = path.at(-1)
    frame.earliest = Math.min(frame.earliest,index)
  }

  function enter(goal,id,t,details) {
    const cacheKey = memoKey(id,t)
    const siblings = path.at(-1)?.local
    if (siblings?.has(cacheKey)) return siblings.get(cacheKey)
    if (memo.has(cacheKey)) return memo.get(cacheKey)
    const frame = {goal,cacheKey,memo,earliest:path.length,...details}
    // A previous proof may pass through this goal. In that case its
    // descendants must close cycles against the new path instead. For
    // example, Tree -> List(Tree) and List(Tree) -> Tree stop differently.
    if (finished.has(goal)) memo = new Map()
    if (goal !== null) active.set(goal,path.length)
    path.push(frame)
  }

  function leave(result) {
    const {goal,cacheKey,memo:outer,earliest} = path.pop()
    memo = outer
    if (goal !== null) {
      active.delete(goal)
      finished.add(goal)
    }
    if (earliest === path.length) memo.set(cacheKey,result)
    else if (path.length) {
      // Even proofs depending on an outer assumption are identical across
      // fields of the same parent. Discard these when that parent returns.
      const parent = path.at(-1)
      parent.local ??= new Map()
      parent.local.set(cacheKey,result)
      dependsOn(earliest)
    }
    return result
  }

  return {path,active,enter,leave,dependsOn,isolate}
}
