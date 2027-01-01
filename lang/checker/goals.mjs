import { foldType, resolve } from './types.mjs'

// Back edges restrict reuse to the lifetime of the assumptions they use.
// The active key decides when to stop descending. Law checks stop at the
// type name, so their memo key must also distinguish substituted arguments.
export function goalMemo() {
  const path = [], active = new Map(), finished = new Set()
  const memo = new Map(), byGoal = new Map()
  let revisiting = 0, scopes = new Set()

  // Only arguments are substituted into prerequisites. A mark on the
  // goal itself is never inspected, but the same type used as an argument
  // must retain that mark. Intern arguments bottom up, including origins.
  const types = new Map(), folded = new WeakMap()
  function argument(t) {
    return foldType(t,(part,args)=>{
      const shape = JSON.stringify([part.name,part.slots && [...part.slots].sort(),args])
      if (!types.has(shape)) types.set(shape,types.size)
      return types.get(shape)
    },folded)
  }

  // Changing incoming origins only matters if a new mark could trigger
  // a growing rule. Proofs already using such rules stay sibling-local.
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
    frame.needs ??= new Set()
    frame.needs.add(index)
  }

  function use(entry) {
    const parent = path.at(-1)
    if (parent && entry.needs) for (const index of entry.needs) dependsOn(index)
    // Laws only validate eligibility. Extra active names can skip work but
    // cannot invalidate a successful check. Only evidence has to preserve
    // exactly where recursion closes, so only it needs the child graph.
    if (parent && entry.key) {
      parent.children ??= new Set()
      parent.children.add(entry)
    }
    return entry.result
  }

  function enter(goal,id,t,details) {
    const cacheKey = JSON.stringify([id,t.name,t.args.map(argument)])
    const sibling = path.at(-1)?.local?.get(cacheKey)
    if (sibling) return use(sibling)
    // Only search frames holding open results. Direct and wrapped paths
    // can share them while the same recursive assumptions are in scope.
    for (const scope of scopes) {
      const entry = scope.get(details ? goal : cacheKey)
      if (!entry) continue
      const marks = entry.cacheKey === cacheKey ? undefined : origins(t)
      if (!details || reusable(entry,marks)) return use(entry)
    }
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
    const frame = {goal,cacheKey,...details}
    // A back edge across an explicit implementation is illegal. Force
    // derivation to check it instead of returning a structural proof.
    if (details && !details.structural) {
      frame.outer = scopes
      scopes = new Set()
    }
    path.push(frame)
  }

  function leave(result) {
    const {goal,key,cacheKey,needs,children,scope,outer} = path.pop()
    if (scope) scopes.delete(scope)
    if (outer) scopes = outer
    if (goal !== null) {
      active.delete(goal)
      if (finished.has(goal)) revisiting--
      finished.add(goal)
    }
    needs?.delete(path.length)
    const entry = {goal,key,children,result,needs,cacheKey}
    if (!needs?.size) {
      memo.set(cacheKey,entry)
      if (key) byGoal.set(goal,entry)
    } else if (needs.has(-1)) {
      // Growing rules depend on the exact path that introduced the slots.
      const parent = path.at(-1)
      if (parent) {
        parent.local ??= new Map()
        parent.local.set(cacheKey,entry)
      }
    } else {
      // The deepest required frame expires first. Keep all indices so
      // that closing an inner cycle still leaves the outer ones in force.
      let owner = -1
      for (const index of needs) owner = Math.max(owner,index)
      const frame = path[owner]
      if (!frame.scope) {
        frame.scope = new Map()
        scopes.add(frame.scope)
      }
      frame.scope.set(key ? goal : cacheKey,entry)
    }
    return use(entry)
  }

  return {path,active,enter,leave,dependsOn}
}
