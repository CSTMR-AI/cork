import { foldType, resolve } from './types.mjs'

// Intern one ordered argument DAG in postorder. IDs are local to this key:
// shared and independently allocated copies produce the same table. A
// validation-wide interner would retain even the substitutions we decline
// to cache. Only the current binder's names become numeric positions.
export function goalKey(id,t,binders,transparent) {
  const nodes = new Map(), folded = new Map()
  const name = part=>binders?.get(part.name) ?? part.name
  function intern(part,args) {
    if (args.length === 1 && transparent?.(id,part.name)) return args[0]
    const shape = JSON.stringify([name(part),part.slots && [...part.slots].sort(),args])
    if (!nodes.has(shape)) nodes.set(shape,nodes.size)
    return nodes.get(shape)
  }
  // Only arguments are substituted into prerequisites. The mark on the
  // goal itself cannot trigger growth, even when the same node as an
  // argument would need its mark.
  const roots = t.args.map(a=>foldType(a,intern,folded))
  return JSON.stringify([id,name(t),roots,[...nodes.keys()]])
}

const substitutions = 8, budget = 2*1024*1024

// Charge each substitution to the source obligation that produced it,
// but look it up across all sites in the same assumption scope.
// Proofs are already owned by the caller, so reuse checks walk the actual
// evidence rather than retaining a parallel graph of unadmitted entries.
export function goalMemo({binders,transparent,reusable} = {}) {
  const path = [], active = new Map()
  const scopeTable = ()=>({buckets:new Map(),index:new Map()})
  const closed = scopeTable(), admitted = new Set()
  const retained = {get entries() { return admitted.size },bytes:0}
  let scopes = new Set()

  function origins(t) {
    const keys = new Set(), parts = new Set(t.args)
    for (const input of parts) {
      const part = resolve(input)
      for (const slot of part.slots || []) keys.add(slot.slice(0,slot.lastIndexOf('/')))
      for (const a of part.args) parts.add(a)
    }
    return keys
  }

  function dependsOn(index) {
    const frame = path.at(-1)
    frame.needs ??= new Set()
    frame.needs.add(index)
  }

  function use({result,needs}) {
    if (path.length && needs) for (const index of needs) dependsOn(index)
    return result
  }

  function enter(goal,id,t,{key,structural,site = id+'/'+t.name} = {}) {
    let cacheKey, marks
    function lookup(scope) {
      if (!scope.index.size) return
      // Evidence also has a solved identity without slot origins. Reuse
      // across origins requires checking for growth in the actual proof.
      if (!key) cacheKey ??= goalKey(id,t,binders,transparent)
      const candidates = scope.index.get(key ? goal : cacheKey)
      if (!candidates) return
      cacheKey ??= goalKey(id,t,binders,transparent)
      for (const entry of candidates) {
        const exact = entry.cacheKey === cacheKey
        if (entry.needs?.has(-1)) {
          if (exact && scope === path.at(-1)?.scope) return use(entry)
          continue
        }
        if (!key) return use(entry)
        if (!exact) marks ??= origins(t)
        if (reusable(entry.result,active,exact ? undefined : marks)) return use(entry)
      }
    }
    for (const scope of scopes) {
      const hit = lookup(scope)
      if (hit) return hit
    }
    const hit = lookup(closed)
    if (hit) return hit
    if (goal !== null) active.set(goal,path.length)
    // Keep only short lookup keys on the active path. A chain of
    // decreasing argument suffixes would otherwise take quadratic space.
    const frame = {goal,site,id,t,key,structural}
    if (cacheKey?.length <= 1024) frame.cacheKey = cacheKey
    // An open structural proof cannot bypass an implementation edge.
    if (key && !structural) {
      frame.outer = scopes
      scopes = new Set()
    }
    path.push(frame)
  }

  function discard(entry) {
    const {target,site,index,bytes} = entry
    const candidates = target.index.get(index)
    candidates.delete(entry)
    if (!candidates.size) target.index.delete(index)
    const bucket = target.buckets.get(site)
    bucket.splice(bucket.indexOf(entry),1)
    if (!bucket.length) target.buckets.delete(site)
    admitted.delete(entry)
    retained.bytes -= bytes
  }

  // Reserve space for the most recent substitutions. Freezing a full
  // bucket on its first K misses would expand every later branching proof.
  function remember(target,entry) {
    const {site,index,bytes} = entry
    if (bytes > budget) return
    const bucket = target.buckets.get(site)
    if (bucket?.length === substitutions) discard(bucket[0])
    while (retained.bytes+bytes > budget) discard(admitted.values().next().value)
    if (!target.buckets.has(site)) target.buckets.set(site,[])
    if (!target.index.has(index)) target.index.set(index,new Set())
    entry.target = target
    target.buckets.get(site).push(entry)
    target.index.get(index).add(entry)
    admitted.add(entry)
    retained.bytes += bytes
  }

  function leave(result) {
    const {goal,key,site,id,t,cacheKey:shortKey,needs,scope,outer} = path.pop()
    if (scope) {
      scopes.delete(scope)
      for (const bucket of scope.buckets.values()) while (bucket.length) discard(bucket.at(-1))
    }
    if (outer) scopes = outer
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
      owner.scope = scopeTable()
      scopes.add(owner.scope)
    }
    // Charge UTF-16 keys, entry/index overhead and dependency indices. Oversized
    // results run uncached and still propagate every assumption.
    const cacheKey = shortKey ?? goalKey(id,t,binders,transparent)
    const chars = (typeof site === 'string' ? site.length : 0)+cacheKey.length+(goal?.length || 0)
    const bytes = 512+2*chars+32*(needs?.size || 0)
    const entry = {index:key ? goal : cacheKey,site,cacheKey,result,needs,bytes}
    if (owner || !needs?.size) remember(owner ? owner.scope : closed,entry)
    return use(entry)
  }

  return {path,active,enter,leave,dependsOn,retained}
}
