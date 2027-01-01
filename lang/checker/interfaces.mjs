import { error } from './source.mjs'
import { type, resolve, show, substitute, solve, errorFields, payloadTypes } from './types.mjs'

const derived = new Set(['Eq','Show','Generate','Json'])
const standard = ['List','Maybe','Result']
const value = t => /^[a-z]/.test(t.name)
const keyOf = (id,t) => id + '/' + t.name
const signatures = d => d.methods.filter(m => m.kind === 'sig')

function specialize(t, variable, head) {
  const args = t.args.map(a => specialize(a,variable,head))
  if (t.name === variable) return type(head.name,...args,...head.args.filter(a => a.name !== '_'))
  return { ...t,args }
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
  function kind(d, path = new Set()) {
    if (path.has(d.id)) error(d,'cyclic interface inheritance')
    if (d.arity !== undefined) return d.arity
    const kinds = new Set()
    function visit(t) {
      if (t.name === d.variable) kinds.add(t.args.length)
      t.args.forEach(visit)
    }
    for (const p of d.parents) {
      if (p.type.name !== d.variable || p.type.args.length) error(p,'parent must use the interface parameter')
      kinds.add(kind(get(p.id,p),new Set(path).add(d.id)))
    }
    for (const m of signatures(d)) visit(m.type)
    if (kinds.size > 1 || [...kinds].some(k => k > 1)) error(d,'inconsistent interface kind')
    return d.arity = [...kinds][0] || 0
  }
  for (const d of interfaces.values()) {
    kind(d)
    for (const m of signatures(d)) {
      if (m.type.name !== 'Fn' || m.type.params.some(p => p.block) || m.needs.length || m.fails.length)
        error(m,'interface operations require pure ordinary functions')
      operations.push({ ...m, requirements:[{ id:d.id,type:type(d.variable) },...m.requirements] })
    }
  }
  function validate(sig) {
    const seen = new Map()
    function record(name,n) {
      if (n > 1 || (seen.has(name) && seen.get(name) !== n)) error(sig,'inconsistent kind for ' + name)
      seen.set(name,n)
    }
    function visit(t) {
      if (value(t)) record(t.name,t.args.length)
      t.args.forEach(visit)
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
      error(d,'implementation must own interface or outer constructor')
    if (explicit.has(key) || builtin(d.id,head)) error(d,'duplicate implementation ' + key)
    for (const r of d.requirements) {
      get(r.id,r)
      if (!slots.some(s => s.name === r.type.name) || r.type.args.length) error(r,'expected smaller implementation parameter')
    }
    explicit.set(key,{...d,slots})
  }
  const dispatch = new Map()
  for (const [key,d] of explicit) {
    const iface = get(d.id,d)
    for (const p of iface.parents) {
      if (!explicit.has(keyOf(p.id,d.head)) && !builtin(p.id,d.head)) error(d,'missing parent ' + p.id)
    }
    const ops = signatures(iface)
    const targets = new Map()
    dispatch.set(key,targets)
    for (const eq of d.methods) if (!ops.some(m => m.id === eq.id)) error(eq,'unexpected operation')
    for (const op of ops) {
      const sig = { ...op, type:specialize(op.type,iface.variable,d.head),
        requirements:[...d.requirements,...op.requirements], implementation:true, line:d.line }
      targets.set(op.id,sig)
      methods.push([sig,d.methods.filter(eq => eq.id === op.id)])
    }
  }

  function implies(id, wanted) {
    return id === wanted || get(id,{}).parents.some(p => implies(p.id,wanted))
  }
  // Marks belong to local argument copies. A slot nested inside its next
  // instantiation would produce infinitely many distinct goals.
  function nested(t,slot) {
    return t.args.some(a=>a.slots?.has(slot) || nested(a,slot))
  }
  function prove(id, t, assumptions, pos, path = [], rules = new Set()) {
    t = solve(t,pos)
    const key = keyOf(id,t)
    const goal = id + '(' + show(t) + ')'
    if (assumptions.some(a => implies(a.id,id) && show(a.type) === show(t))) return { key, given:true }
    // A derived cycle may come back through a built-in container first.
    // Only close an exact goal and only along structural derivation edges.
    const start = path.findIndex(p=>p.goal === goal)
    if (start >= 0) {
      if (path.slice(start).every(p=>p.structural)) return { key, recursive:true }
      error(pos,'cyclic evidence for ' + goal)
    }
    const next = [...path,{key,goal,structural:derived.has(id) && !explicit.has(key)}]
    const dependencies = []
    const need = (i,u) => dependencies.push(prove(i,u,assumptions,pos,next,rules))
    const impl = explicit.get(key)
    if (impl) {
      const vars = new Map(impl.slots.map((s,i) => [s.name,t.args[i]]))
      for (const r of impl.requirements) need(r.id,substitute(r.type,vars))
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
          parts.push(recursive ? {key,recursive:true} : {key,arguments:part.args.map(show)})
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
          if (!rules.has(key)) {
            const general = new Set(rules).add(key)
            const given = d.vars.map(n=>({id,type:type(n)}))
            for (const f of fields) dependencies.push(prove(id,f,given,pos,[],general))
          }
          for (const a of t.args) need(id,a)
          return {key,arguments:t.args.map(show),recursive:true,dependencies}
        }
        const vars = new Map(d.vars.map((n,i)=>{
          const a = resolve(t.args[i])
          return [n,{...a,slots:new Set(a.slots).add(slot(i))}]
        }))
        for (const f of fields) need(id,substitute(f,vars))
      } else for (const a of t.args) need(id,a)
    } else if (['Monoid','Semigroup'].includes(id) && t.name === 'Maybe' && id === 'Semigroup')
      need('Semigroup',t.args[0])
    for (const p of get(id,pos).parents) need(p.id,t)
    return { key, arguments:t.args.map(show), dependencies }
  }
  function request(node,ctx,id,t,operation,parameter) {
    requests.push({ node, assumptions:ctx.given || [], id,t,operation,parameter, caller:ctx.owner, supplies:ctx.supplies })
  }
  // Resolve operation uses after inference. Follow a generic parameter
  // through forwarded constraints at this instantiation only, so neither
  // unused methods nor other instances acquire the caller's bound.
  function implementationCalls(recordCall) {
    const uses = new Map()
    for (const r of requests) {
      if (!uses.has(r.caller)) uses.set(r.caller,[])
      uses.get(r.caller).push(r)
    }
    const nodes = new Map(), work = []
    function connect(r,t,caller) {
      t = resolve(t)
      if (value(t)) return
      // Keep supplies on their original edges. Recursive forwarding
      // revisits the same request with the same inferred type.
      if (!nodes.has(t)) nodes.set(t,new Map())
      const byRequest = nodes.get(t)
      if (!byRequest.has(r)) {
        const node = {r,t}
        byRequest.set(r,node)
        work.push(node)
      }
      recordCall(byRequest.get(r),r.supplies,caller)
    }
    for (const r of requests) if (r.caller) connect(r,r.t,r.caller)
    for (const node of work) {
      const {r,t} = node
      const key = keyOf(r.id,t)
      const sig = dispatch.get(key)?.get(r.operation)
      if (sig) recordCall(sig,null,node)
      for (const use of uses.get(sig || r.operation) || []) {
        const param = resolve(use.t).name
        if (sig) {
          // Implementation constraints refer to smaller head arguments.
          const i = explicit.get(key).slots.findIndex(s=>s.name === param)
          if (i >= 0 && t.args[i]) connect(use,t.args[i],node)
        } else if (param === r.parameter && implies(r.id,use.id)) connect(use,t,node)
      }
    }
  }
  function descriptor(t) {
    t = resolve(t)
    return type(t.name,...t.args.map(descriptor))
  }
  function finish() {
    for (const r of requests) {
      const proof = prove(r.id,r.t,r.assumptions,r.node)
      r.node.proofs ??= []
      r.node.proofs.push({...proof,type:descriptor(r.t)})
      evidence.push({ line:r.node.line, operation:r.operation, ...proof })
    }
  }
  return { methods, operations, request, implementationCalls, finish, evidence, validate }
}
