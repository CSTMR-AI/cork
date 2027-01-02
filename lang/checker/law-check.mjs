import { plan, picked } from '../verify/laws.mjs'
import { inputs, label } from '../verify/inputs.mjs'
import { goalMemo } from './goals.mjs'
import { appliedType, evaluateGoals, foldType } from './types.mjs'
import { error } from './source.mjs'

// Use the runner's exact substitutions, generated binders and comparison
// sites. This pass inspects types only. It never instantiates a provider,
// executes a callback, or draws from a user generator.
// `used` hears each written implementation a law's values can reach, and whether
// that is only possible: collection stopped early, or a written
// implementation's requirement led there and it may never use it.
// `instance` hears each type an implementation is taken at: a substitution a law
// runs over, with the declarations that put its types into the program, and
// each generator or comparison of a law's values.
export function checkLaws(tree,positions,used,instance) {
  const data = tree.filter(d=>d.kind === 'data' || d.kind === 'error')
  const types = new Map(data.map(d=>[d.id,d]))
  const implementations = new Set(tree.filter(d=>d.kind === 'impl').map(d=>d.id+'/'+d.target))
  const bundle = {tree,data,definitions:Object.create(null),checks:[]}
  const gen = inputs(bundle,{})
  const bodies = new Map()
  const pickFor = (id,head)=>picked(id,op=>implementations.has(op+'/'+head))
  const implemented = (id,head)=>!!pickFor(id,head)

  // A value parameter can only contribute its eligibility. An applied
  // constructor parameter can inspect the head of its substitution, so
  // keep full keys in that case.
  const firstOrder = data.every(d=>{
    if (!d.vars?.length) return true
    const fields = d.fields?.map(f=>f.value) ?? d.constructors.flatMap(c=>c.args)
    return fields.every(t=>foldType(t,(part,args)=>
      !(part.args.length && d.vars.includes(part.name)) && args.every(Boolean)))
  })
  function transparent(id,head) {
    return firstOrder && (head === 'List' || head === 'Maybe') && !types.has(head) && !implemented(id,head)
  }

  // Compile the runner's ordered shapes once per declaration. Numeric
  // placeholders denote formal positions, independent of binder spelling.
  // Substitute only the next obligation, keeping concrete diagnostic types
  // separate from the reduced keys used for successful checks.
  function* obligations(t,id) {
    const d = types.get(t.name)
    if (d?.kind !== 'data' || d.vars.length !== t.args.length) {
      const shapes = gen.shapes(t)
      const parts = shapes.length ? shapes.flatMap(s=>s.args) : t.args
      for (const part of parts) yield [part,id]
      return
    }
    if (!bodies.has(d)) {
      const formals = d.vars.map((_,i)=>appliedType(i,[]))
      const shapes = gen.shapes(appliedType(t.name,formals))
      bodies.set(d,shapes.length ? shapes.flatMap(s=>s.args) : formals)
    }
    for (const field of bodies.get(d)) {
      const obligation = !t.args.length ? field : foldType(field,(part,args)=>{
        if (typeof part.name !== 'number') return appliedType(part.name,args)
        const actual = t.args[part.name]
        return args.length ? appliedType(actual.name,args.concat(actual.args)) : actual
      })
      yield [obligation,id]
    }
  }

  // Collection is apart from the check below. That stops at a type it has
  // already entered, and so does not look behind the first Box of Box(Box(Token)).
  const written = tree.filter(d=>d.kind === 'impl')
  const size = t=>foldType(t,(part,args)=>args.reduce((sum,n)=>sum+n,1))
  function collect(law,binders,comparisons) {
    const seen = new Set()
    const work = [...binders.map(t=>[t,'Generate']),...comparisons.map(t=>[t,'compare'])]
    while (work.length) {
      // `maybe` marks what only a written implementation's requirement led to.
      // The implementation may never use it.
      const [t,id,maybe = false] = work.pop()
      // A type that grows at each step never repeats, so stop by its size.
      if (size(t) > 200 || seen.size >= 1000) {
        possible(law,t)
        continue
      }
      const key = maybe+' '+id+' '+label(t)
      if (seen.has(key)) continue
      seen.add(key)
      const pick = pickFor(id,t.name)
      const found = written.filter(d=>d.target === t.name && d.id === pick)
      // A written implementation reaches an argument only through what it requires.
      for (const d of found) {
        used(law,d.id,d.target,maybe)
        instance?.(law,d,t,[])
        for (const r of d.requirements) {
          const at = d.head.args.findIndex(a=>a.name === r.type.name)
          if (t.args[at]) work.push([t.args[at],r.id,true])
        }
      }
      if (!found.length) for (const [part,next] of obligations(t,id)) work.push([part,next,maybe])
    }
  }
  // Every implementation for a type that `t` can contain.
  function possible(law,t) {
    const heads = new Set(), seen = new Set(), work = [t]
    while (work.length) {
      const part = work.pop()
      // Arguments such as Pair(a,a) share one object, many levels deep.
      if (seen.has(part)) continue
      seen.add(part)
      for (const a of part.args) work.push(a)
      if (heads.has(part.name)) continue
      heads.add(part.name)
      // The parts the runner would draw, which covers error payloads.
      for (const s of gen.shapes(part)) for (const a of s.args) work.push(a)
    }
    for (const d of written) if (heads.has(d.target)) used(law,d.id,d.target,true)
  }

  function validate(owner,name,binders,comparisons,law,target,selected) {
    const walk = goalMemo({transparent})
    function* visit(t,id) {
      while (t.args.length === 1 && transparent(id,t.name)) t = t.args[0]
      if (implemented(id,t.name)) return
      if (types.get(t.name)?.opaque || id === 'compare' && t.name === 'Fn')
        error(positions[tree.indexOf(owner)],name+' requires '+(id === 'compare' ? 'Eq or Observe' : 'Generate')+' for '+label(t))
      if (walk.active.has(t.name)) return walk.dependsOn(walk.active.get(t.name))
      const goal = types.has(t.name) ? t.name : null
      if (walk.enter(goal,id,t)) return
      yield* obligations(t,id)
      walk.leave(true)
    }
    for (const t of binders) evaluateGoals(visit,t,'generate')
    for (const t of comparisons) evaluateGoals(visit,t,'compare')
    // A built-in interface's laws are not written. Their values rest on the
    // implementation they are run for.
    const dependant = law ?? (owner.kind === 'impl' ? owner : null)
    if (used && dependant) collect(dependant,binders,comparisons)
    if (instance && target && dependant) instance(dependant,owner,target,selected)
  }
  plan(bundle,{validate,sources:!!instance},gen)
}
