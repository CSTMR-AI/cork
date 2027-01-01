import { resolve } from './types.mjs'

const parameter = name => /^[a-z]/.test(name)

// An effect can depend on which provider supplies a service or which
// implementation handles a type variable. Discard conflicting choices,
// discharge known ones and carry the rest into the caller's scope.
function instantiateConditions(conditions,{when,vars,supplies}) {
  const result = new Map(when)
  for (const [name,choice] of conditions) {
    let key = name
    if (parameter(name)) {
      if (!vars?.has(name)) return
      key = resolve(vars.get(name)).name
      if (!parameter(key)) {
        if (key !== choice) return
        continue
      }
    } else if (supplies.has(name)) {
      if (supplies.get(name) !== choice) return
      continue
    }
    if (result.has(key) && result.get(key) !== choice) return
    result.set(key,choice)
  }
  return result
}

// Summarise each body by its services and the operations it actually uses
// on type parameters. Instantiate the latter on each incoming call, never
// on the shared declaration. Only bare parameters travel back across calls,
// so even recursion at progressively nested types has a finite summary.
export function inferNeeds(bodies,{operations,implementations}) {
  const ops = new Map(operations.map(op=>[op.id,op]))
  const summaries = new Map(), work = []
  const methods = new Map()
  for (const owner of bodies.keys()) {
    summaries.set(owner,{needs:new Set(),facts:new Map(),callers:[]})
    if (owner.provider) {
      const name = owner.provider.service+'.'+owner.id
      if (!methods.has(name)) methods.set(name,[])
      methods.get(name).push(owner)
    }
  }

  // An edge can become known after its callee's effects, or vice versa.
  // Queue each new combination and iterate to a fixed point.
  function connect(owner,callee,vars,supplies,when = new Map()) {
    const body = summaries.get(callee)
    if (!body) return
    const edge = {owner,vars,supplies,when}
    body.callers.push(edge)
    for (const fact of body.facts.values()) work.push({edge,fact})
  }
  function add(owner,effect,when) {
    const body = summaries.get(owner)
    const key = JSON.stringify([effect.service,effect.operation,effect.param,
      [...(effect.supplies || [])].sort(),[...when].sort()])
    if (body.facts.has(key)) return
    const fact = {...effect,when}
    body.facts.set(key,fact)
    if (effect.service && !when.size) body.needs.add(effect.service)
    for (const edge of body.callers) work.push({edge,fact})
  }

  function dispatch(owner,operation,t,supplies,when,methodVars) {
    const targets = implementations.get(operation)
    if (!targets || !t) return
    t = resolve(t)
    if (parameter(t.name)) {
      add(owner,{operation,param:t.name,supplies},when)
      // A method can also quantify over its own arguments, e.g.
      // route : (k, b) -> Int given Lookup(b). Follow uses of b only
      // under the condition that k selects that particular method.
      if (methodVars && ops.get(operation).requirements.length > 1) {
        for (const [head,{sig,slots}] of targets) {
          const vars = new Map(methodVars)
          for (const slot of slots) vars.delete(slot.name)
          connect(owner,sig,vars,supplies,new Map([[t.name,head]]))
        }
      }
      return
    }
    // find(Some(x)) selects Lookup(Maybe(a)). Bind its slot to the
    // inferred type of x, including any further type constructors.
    const target = targets.get(t.name)
    if (!target) return
    const vars = new Map(methodVars)
    target.slots.forEach((slot,i)=>vars.set(slot.name,t.args[i]))
    connect(owner,target.sig,vars,supplies,when)
  }

  for (const [owner,body] of bodies) {
    for (const service of body.needs) add(owner,{service},new Map())
    for (const {callee,vars,supplies} of body.calls) {
      const local = new Map([...(supplies || [])].map(([service,p])=>[service,p.id]))
      const op = ops.get(callee)
      if (op) dispatch(owner,callee,vars.get(op.requirements[0].type.name),local,new Map(),vars)
      else if (methods.has(callee) && vars.size) {
        // Installing a provider includes all its methods. A call also
        // instantiates the specific method, possibly before the caller
        // supplies the service in an enclosing with.
        for (const sig of methods.get(callee)) {
          const {service,id} = sig.provider
          if (local.has(service) && local.get(service) !== id) continue
          const when = local.has(service) ? new Map() : new Map([[service,id]])
          connect(owner,sig,vars,local,when)
        }
      } else connect(owner,callee,vars,local)
    }
  }
  for (const {edge,fact} of work) {
    const {owner,vars,supplies} = edge
    const when = instantiateConditions(fact.when,edge)
    if (!when) continue
    if (fact.service) {
      if (!supplies.has(fact.service)) add(owner,{service:fact.service},when)
    } else {
      dispatch(owner,fact.operation,vars?.get(fact.param),new Map([...supplies,...fact.supplies]),when)
    }
  }
  return new Map([...summaries].map(([owner,body])=>[owner,body.needs]))
}
