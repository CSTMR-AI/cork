import { appendAll } from './arrays.mjs'
import { error } from './source.mjs'
import { type, appliedType, resolve, show, substitute, solve, evaluateGoals, foldType, typePrinter, errorFields, payloadTypes } from './types.mjs'

// Keep the checker's links off the serializable proofs. The same links
// work for cached prelude equations and for user-defined operations.
const givenSlots = new WeakMap()
const resolutions = new WeakMap()

export function givenEntry(proof,given) {
  const slot = givenSlots.get(proof)
  let entry = slot && given[slot.index]
  for (const parent of slot?.parents || []) entry = entry?.dependencies.at(parent)
  return entry
}

export function dictionary(proof,given,retain) {
  const entries = new Map(), work = [proof]
  while (work.length) {
    const site = work.pop()
    if (entries.has(site)) continue
    if (site.given) {
      entries.set(site,givenEntry(site,given))
      continue
    }
    // A growing derivation carries both the general rule's field proofs
    // and the actual arguments. Only the latter belong to the caller.
    const resolution = resolutions.get(site)
    const rule = resolution?.rule
    const inputs = rule ? site.dependencies.slice(-rule.vars.length) : site.dependencies || []
    if (inputs.some(p=>!entries.has(p))) {
      work.push(site)
      for (let i=inputs.length-1;i>=0;i--) if (!entries.has(inputs[i])) work.push(inputs[i])
    } else entries.set(site,retain(site,resolution,inputs.map(p=>entries.get(p))))
  }
  return entries.get(proof)
}

const derived = new Set(['Eq','Show','Generate','Json'])
const standard = ['List','Maybe','Result']
const value = t => /^[a-z]/.test(t.name)
const keyOf = (id,t) => id + '/' + t.name
const signatures = d => d.methods.filter(m => m.kind === 'sig')

function* parts(root) {
  const work = [root]
  while (work.length) {
    const t = work.pop()
    yield t
    for (let i=t.args.length-1;i>=0;i--) work.push(t.args[i])
  }
}

function specialize(root,variable,head) {
  return foldType(root,(t,args)=>{
    if (t.name === variable) return appliedType(head.name,args.concat(head.args.filter(a => a.name !== '_')))
    return { ...t,args }
  })
}

export function instances(items, arities, data, errors) {
  const interfaces = new Map(), explicit = new Map(), methods = [], operations = []
  const evidence = [], requests = []
  for (const d of items.filter(d => d.kind === 'interface')) {
    if (interfaces.has(d.id)) error(d,'duplicate interface ' + d.id)
    interfaces.set(d.id,d)
  }
  function get(id,pos) {
    if (!interfaces.has(id)) error(pos,'unknown interface ' + id)
    return interfaces.get(id)
  }
  function* kind(d,path) {
    if (path.has(d.id)) error(d,'cyclic interface inheritance',
      {repair:'Remove a parent requirement that leads back to the same interface.'})
    if (d.arity !== undefined) return d.arity
    const kinds = new Set()
    path.add(d.id)
    for (const p of d.parents) {
      if (p.type.name !== d.variable || p.type.args.length) error(p,'parent must use the interface parameter',
        {repair:'Pass the interface’s own type variable to its parent constraint.'})
      kinds.add(yield [get(p.id,p),path])
    }
    path.delete(d.id)
    for (const m of signatures(d)) for (const t of parts(m.type))
      if (t.name === d.variable) kinds.add(t.args.length)
    if (kinds.size > 1 || [...kinds].some(k => k > 1)) error(d,'inconsistent interface kind')
    return d.arity = [...kinds][0] || 0
  }
  for (const d of interfaces.values()) {
    evaluateGoals(kind,d,new Set())
    for (const m of signatures(d)) {
      if (m.type.name !== 'Fn' || m.type.params.some(p => p.block) || m.needs.length || m.fails.length)
        error(m,'interface operations require pure ordinary functions',
          {repair:'Use an arrow signature without do parameters, needs or fails for the interface operation.'})
      operations.push({ ...m, requirements:[{ id:d.id,type:type(d.variable) },...m.requirements] })
    }
  }
  function validate(sig) {
    const seen = new Map()
    function record(name,n) {
      if (n > 1 || (seen.has(name) && seen.get(name) !== n)) error(sig,'inconsistent kind for ' + name)
      seen.set(name,n)
    }
    function visit(root) {
      for (const t of parts(root)) if (value(t)) record(t.name,t.args.length)
    }
    visit(sig.type)
    for (const r of sig.requirements || []) {
      const k = get(r.id,sig).arity
      if (value(r.type) && !r.type.args.length) record(r.type.name,k)
      else {
        if (k && !(arities.get(r.type.name) === 1 && !r.type.args.length) &&
          !(r.type.args[0]?.name === '_' && r.type.args.length === arities.get(r.type.name)))
          error(sig,'expected open constructor for ' + r.id)
        visit(r.type)
      }
    }
  }
  function builtin(id,t) {
    if (get(id,t).arity) return standard.includes(t.name) &&
      ['Functor','Apply','Applicative','Chain','Monad','Foldable','Traversable'].includes(id)
    if (derived.has(id)) return !value(t) && !['Fn','?','@'].includes(t.name) && !data.get(t.name)?.opaque
    if (id === 'Ord') return ['Int','Float','Decimal','Text','Bool'].includes(t.name)
    if (['Semigroup','Monoid'].includes(id)) return ['Text','List','Maybe'].includes(t.name)
    return false
  }
  for (const d of items.filter(d => d.kind === 'impl')) {
    const iface = get(d.id,d)
    const head = d.head
    const key = keyOf(d.id,head)
    const slots = head.args.filter(t => t.name !== '_')
    const arity = arities.get(head.name)
    if (arity === undefined || arity !== slots.length + iface.arity ||
        (iface.arity && arity > 1 && head.args[0]?.name !== '_') ||
        (!iface.arity && slots.length !== head.args.length) ||
        slots.some(t => !value(t) || t.args.length) || new Set(slots.map(t => t.name)).size !== slots.length)
      error(d,'invalid implementation head ' + show(head))
    if (!data.has(head.name) && !items.some(x => x.kind === 'interface' && x.id === d.id && x === iface && !x.builtin) && !builtin(d.id,head))
      error(d,'implementation must own interface or outer constructor',
        {repair:'Move the implementation to the module declaring the interface or the outer data type.'})
    if (explicit.has(key) || builtin(d.id,head)) error(d,'duplicate implementation ' + key)
    for (const r of d.requirements) {
      get(r.id,r)
      if (!slots.some(s => s.name === r.type.name) || r.type.args.length) error(r,'expected smaller implementation parameter',
        {repair:'Constrain a type variable from the implementation head in the given clause.'})
    }
    explicit.set(key,{...d,slots})
  }
  for (const d of explicit.values()) {
    const iface = get(d.id,d)
    for (const p of iface.parents) {
      if (!explicit.has(keyOf(p.id,d.head)) && !builtin(p.id,d.head)) error(d,'missing parent ' + p.id)
    }
    d.signatures = new Map()
    const ops = signatures(iface)
    for (const eq of d.methods) if (!ops.some(m => m.id === eq.id)) error(eq,'unexpected operation',
      {repair:'Keep only equations for operations declared by the implemented interface.'})
    for (const op of ops) {
      const sig = { ...op, type:specialize(op.type,iface.variable,d.head),
        requirements:[...d.requirements,...op.requirements], implementation:true, line:d.line }
      d.signatures.set(op.id,sig)
      methods.push([sig,d.methods.filter(eq => eq.id === op.id)])
    }
  }

  // Parents follow the implementation prerequisites in a proof. Record
  // their positions from the end, independent of the concrete instance.
  function implication(id,wanted) {
    const work = [{id}], seen = new Set()
    while (work.length) {
      const current = work.pop()
      if (current.id === wanted) {
        const path = []
        for (let p=current;p.from;p=p.from) path.push(p.index)
        return path.reverse()
      }
      if (seen.has(current.id)) continue
      seen.add(current.id)
      const parents = get(current.id,{}).parents
      for (let i=parents.length-1;i>=0;i--)
        work.push({id:parents[i].id,index:i-parents.length,from:current})
    }
  }
  // Marks belong to local argument copies. A slot nested inside its next
  // instantiation would produce infinitely many distinct goals.
  function nested(t,slot) {
    for (const a of parts(t)) if (a !== t && a.slots?.has(slot)) return true
    return false
  }

  const demanded = new WeakSet()
  function scope(assumptions,rules = new Map()) {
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
    return {assumptions,rules,path:[],active:new Map(),memo:new Map(),memoKey,cycles:0}
  }

  function prove(id,t,assumptions,pos) {
    const print = typePrinter()
    return evaluateGoals((id,t,context)=>derive(id,t,context,pos,print),id,t,scope(assumptions))
  }

  function* derive(id,t,context,pos,print) {
    const {assumptions,path,active,memo} = context
    t = solve(t,pos)
    const key = keyOf(id,t)
    const goal = id + '(' + print(t) + ')'
    for (const [index,a] of assumptions.entries()) {
      const parents = implication(a.id,id)
      if (!parents || print(a.type) !== print(t)) continue
      const proof = {key,given:true}
      // Assumptions introduced for a recursive derivation are local to
      // its general rule. The actual arguments have separate proofs.
      demanded.add(a)
      givenSlots.set(proof,{index,parents})
      return proof
    }
    // A derived cycle may come back through a built-in container first.
    // Only close an exact goal and only along structural derivation edges.
    if (active.has(goal)) {
      if (path.slice(active.get(goal)).some(p=>!p.structural)) error(pos,'cyclic evidence for ' + goal)
      context.cycles++
      return {key,recursive:true}
    }
    // Check path-local assumptions first. Only a finished derivation
    // without a back edge or growing rule can be shared in this scope.
    const cacheKey = context.memoKey(id,t)
    if (memo.has(cacheKey)) return memo.get(cacheKey)
    const cycles = context.cycles
    active.set(goal,path.length)
    path.push({key,structural:derived.has(id) && !explicit.has(key)})
    const proof = yield* prerequisites(id,t,key,goal,context,pos,print)
    path.pop()
    active.delete(goal)
    if (cycles === context.cycles) memo.set(cacheKey,proof)
    return proof
  }

  function* prerequisites(id,t,key,goal,context,pos,print) {
    const {path,rules} = context
    const dependencies = []
    const impl = explicit.get(key)
    if (impl) {
      const vars = new Map(impl.slots.map((s,i) => [s.name,t.args[i]]))
      for (const r of impl.requirements) dependencies.push(yield [r.id,substitute(r.type,vars),context])
    } else if (!builtin(id,t)) error(pos,'no evidence for ' + goal)
    else if (t.name === 'Errors' && id === 'Json') {
      // Error unions have built-in Json. Their declarations have already
      // passed the opacity check. Describe each field and its reachable
      // types without imposing new constraints on free record variables.
      // Keep descendants flat so copying or serializing a proof is safe.
      const seen = new Set()
      for (const field of errorFields(t,errors,seen)) {
        const parts = []
        for (const {t:part,recursive} of payloadTypes(field,data,errors,seen)) {
          if (value(part)) continue
          const key = keyOf(id,part)
          parts.push(recursive ? {key,recursive:true} : {key,arguments:part.args.map(print)})
        }
        const [root,...children] = parts
        if (root) dependencies.push({...root,dependencies:children})
      }
    } else if (derived.has(id) && t.name !== 'Errors') {
      const d = data.get(t.name)
      if (d) {
        const fields = d.fields ? d.fields.map(f => f.value) : d.constructors.flatMap(c => c.args)
        const slot = i=>key+'/'+i
        if (rules.has(key) || t.args.some((a,i)=>nested(a,slot(i)))) {
          // For Nest(a) -> Nest(List(a)), first prove the general rule
          // under the interface assumption for each variable. Instantiating
          // that rule still requires evidence for every new argument.
          const start = rules.has(key) ? 0 : path.findIndex(p=>p.key===key)
          if (path.slice(start).some(p=>!p.structural)) error(pos,'cyclic evidence for '+goal)
          context.cycles++
          let rule = rules.get(key)
          if (!rule) {
            rule = {vars:d.vars,fields:[]}
            const general = new Map(rules).set(key,rule)
            const given = d.vars.map(n=>({id,type:type(n)}))
            const local = scope(given,general)
            for (const f of fields) rule.fields.push(yield [id,f,local])
            appendAll(dependencies,rule.fields)
          }
          // Growth switches from deriving fields to proving arguments.
          // An earlier field proof can contain this very goal as a child.
          // Keep the active path for cycle checks, but share completed
          // proofs only among the new argument obligations.
          const actual = {...context,memo:new Map()}
          for (const a of t.args) dependencies.push(yield [id,a,actual])
          const proof = {key,arguments:t.args.map(print),recursive:true,dependencies}
          resolutions.set(proof,{t,rule})
          return proof
        }
        const vars = new Map(d.vars.map((n,i)=>{
          const a = resolve(t.args[i])
          return [n,{...a,slots:new Set(a.slots).add(slot(i))}]
        }))
        for (const f of fields) dependencies.push(yield [id,substitute(f,vars),context])
      } else for (const a of t.args) dependencies.push(yield [id,a,context])
    } else if (['Monoid','Semigroup'].includes(id) && t.name === 'Maybe' && id === 'Semigroup')
      dependencies.push(yield ['Semigroup',t.args[0],context])
    for (const p of get(id,pos).parents) dependencies.push(yield [p.id,t,context])
    const proof = {key,arguments:t.args.map(print),dependencies}
    resolutions.set(proof,{t,impl})
    return proof
  }
  // Body proofs mark exactly the assumptions they use, including through
  // parent interfaces. Leave all other slots empty, even for closed types.
  function exportProofs(sig) {
    function closed(root,holes) {
      const work = [root]
      for (const t of work) {
        // Union members are error declarations, not type constructors.
        if (t.name === 'Errors') {
          if (!t.args.length || t.args.some(a=>a.args.length || !errors.has(a.name))) return false
          continue
        }
        if (value(t) || (t.name !== 'Fn' &&
            arities.get(t.name) !== t.args.length + (t === root ? holes : 0))) return false
        appendAll(work,t.args)
      }
      return true
    }
    return (sig.requirements || []).map(r=>{
      if (!demanded.has(r)) return
      const t = appliedType(r.type.name,r.type.args.filter(a=>a.name !== '_'))
      if (!closed(t,get(r.id,r).arity)) return
      try {
        return prove(r.id,t,[],sig)
      } catch (e) {
        if (!(e instanceof SyntaxError)) throw e
      }
    })
  }
  function request(node,ctx,id,t,operation) {
    requests.push({ node, assumptions:ctx.given || [], id,t,operation })
  }
  function descriptor(t) {
    return foldType(t,(part,args)=>appliedType(part.name,args))
  }
  function finish() {
    // Bounded modules finish body evidence before checking the export
    // grants. A later call processes only new requests from tests and laws.
    for (const r of requests) {
      const proof = prove(r.id,r.t,r.assumptions,r.node)
      r.node.proofs ??= []
      evidence.push({ line:r.node.line, operation:r.operation, ...proof })
      proof.type = descriptor(r.t)
      r.node.proofs.push(proof)
    }
    requests.length = 0
  }
  return { methods, operations, request, finish, evidence, validate, exportProofs }
}
