import { foldType, resolve } from './types.mjs'

// Number each distinct type bottom up, including the slot origins inside
// it. Shared and independently allocated copies get the same number, so a
// key stays short however large the type is. Numbers are never reused.
export function typeKeys(transparent) {
  let shapes = new Map(), folded = new Map(), next = 0
  const keys = {
    bytes:0,
    of(id,t) {
      const group = transparent ? id : ''
      if (!folded.has(group)) folded.set(group,new WeakMap())
      const number = (part,args)=>{
        if (args.length === 1 && transparent?.(id,part.name)) return args[0]
        const shape = JSON.stringify([part.name,part.slots && [...part.slots].sort(),args])
        if (!shapes.has(shape)) {
          shapes.set(shape,next++)
          keys.bytes += 128+2*shape.length
        }
        return shapes.get(shape)
      }
      // Only arguments are substituted into prerequisites. The mark on the
      // goal itself cannot trigger growth, even when the same node as an
      // argument would need its mark.
      const args = t.args.map(a=>foldType(a,number,folded.get(group)))
      return id+'/'+t.name+'/'+args.join()
    },
    clear() {
      shapes = new Map()
      folded = new Map()
      keys.bytes = 0
    }
  }
  return keys
}

const budget = 2*1024*1024, attempts = 4

// Reuse completed goals within one validation or derivation.
//
// With `reusable` the results are proofs. An acyclic proof is kept until the
// derivation ends. The evidence already owns it, and dropping it would
// derive and store the same proof again on every later path. All other reuse
// is optional: open and recursive results, matches across slot origins, and
// every law check. Those entries share one budget and are dropped together
// when it fills. The walk then continues as if they had never been cached.
export function goalMemo({transparent,reusable} = {}) {
  const path = [], active = new Map(), keys = typeKeys(transparent)
  const closed = new Map()
  let scopes = new Set(), acyclic = new Map(), used = 0

  function origins(t) {
    const marks = new Set(), parts = new Set(t.args)
    for (const input of parts) {
      const part = resolve(input)
      for (const slot of part.slots || []) marks.add(slot.slice(0,slot.lastIndexOf('/')))
      for (const a of part.args) parts.add(a)
    }
    return marks
  }

  function dependsOn(index) {
    const frame = path.at(-1)
    frame.cyclic = true
    frame.needs ??= new Set()
    frame.needs.add(index)
  }

  function use({result,needs,cyclic}) {
    if (path.length) {
      if (cyclic) path.at(-1).cyclic = true
      if (needs) for (const index of needs) dependsOn(index)
    }
    return result
  }

  function enter(goal,id,t,{key,structural} = {}) {
    const exactKey = keys.of(id,t)
    if (reusable && acyclic.has(exactKey)) return acyclic.get(exactKey)
    const index = reusable ? goal : exactKey
    let marks
    function lookup(scope) {
      const entries = scope.get(index)
      // Different slot origins share a goal. Try only the latest few, since
      // rejecting a proof can mean walking all of it.
      for (let i=entries?.length-1, n=0; i>=0 && n<attempts; i--, n++) {
        const entry = entries[i], exact = entry.exactKey === exactKey
        if (entry.needs?.has(-1)) {
          if (exact && scope === path.at(-1)?.scope) return use(entry)
          continue
        }
        if (!reusable) return use(entry)
        if (!exact) marks ??= origins(t)
        if (!reusable(entry.result,active,exact ? undefined : marks)) continue
        if (!entry.cyclic) acyclic.set(exactKey,entry.result)
        return use(entry)
      }
    }
    for (const scope of scopes) {
      const hit = lookup(scope)
      if (hit) return hit
    }
    const hit = lookup(closed)
    if (hit) return hit
    if (goal !== null) active.set(goal,path.length)
    const frame = {goal,index,key,exactKey,structural}
    // An open structural proof cannot bypass an implementation edge.
    if (reusable && !structural) {
      frame.outer = scopes
      scopes = new Set()
    }
    path.push(frame)
  }

  // A growing rule closes its own goal differently, so a proof completed
  // earlier may contain that goal. Share acyclic proofs only among the
  // rule's new argument obligations. Other lookups check the active goals.
  function grow() {
    dependsOn(-1)
    path.at(-1).acyclic = acyclic
    acyclic = new Map()
  }

  function flush() {
    closed.clear()
    for (const frame of path) frame.scope?.clear()
    used = 0
    if (!reusable) keys.clear()
  }

  function remember(scope,entry) {
    entry.bytes = 256+2*entry.index.length+32*(entry.needs?.size || 0)
    if (entry.bytes > budget) return
    if (used+entry.bytes+(reusable ? 0 : keys.bytes) > budget) flush()
    if (!scope.has(entry.index)) scope.set(entry.index,[])
    scope.get(entry.index).push(entry)
    used += entry.bytes
  }

  function leave(result) {
    const frame = path.pop(), {goal,index,exactKey,needs,cyclic} = frame
    if (frame.scope) {
      scopes.delete(frame.scope)
      for (const entries of frame.scope.values()) for (const entry of entries) used -= entry.bytes
    }
    if (frame.outer) scopes = frame.outer
    if (frame.acyclic) acyclic = frame.acyclic
    if (goal !== null) active.delete(goal)
    needs?.delete(path.length)

    // The deepest assumption expires first. Propagate all the others so
    // closing an inner cycle cannot accidentally close an outer one.
    let owner
    if (needs?.has(-1)) owner = path.at(-1) // growing rules are sibling-local
    else if (needs?.size) {
      let index = -1
      for (const i of needs) index = Math.max(index,i)
      owner = path[index]
    }
    if (owner && !owner.scope) {
      owner.scope = new Map()
      scopes.add(owner.scope)
    }
    const entry = {index,exactKey,result,needs,cyclic}
    if (reusable && !cyclic) acyclic.set(exactKey,result)
    if (owner || !needs?.size) remember(owner ? owner.scope : closed,entry)
    return use(entry)
  }

  return {path,active,enter,leave,dependsOn,grow,get retained() { return used+(reusable ? 0 : keys.bytes) }}
}
