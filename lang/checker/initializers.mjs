import { appendAll } from './arrays.mjs'
import { dictionary } from './interfaces.mjs'
import { error } from './source.mjs'
import { foldType } from './types.mjs'

// Types, dictionaries and supplies can encode unbounded counters, and a
// method can test one for zero by dispatching on it. Whether a growing call
// ever reaches a constant is therefore undecidable. Limit the references,
// arguments and nodes retained for repeated calls. The allowance grows with
// the program, so ordinary instantiations of its helpers fit. The first call
// of each body is always expanded.
// Bounding the steps does not by itself bound memory. Every key below must
// hold only numbers and binder names, never another key or printed type: a
// call names its parent instance, installation, types and dictionaries by id.
const repeatAllowance = 50000, allowancePerReference = 16
// Look for a cycle each time the graph doubles beyond this many nodes, so a
// cycle near the initializer does not wait for an unbounded search.
const firstReport = 1024

// Build one graph of instantiated calls. A node is a body together with its
// dictionaries, type arguments and captured supplies, so every path in the
// graph is a path some initializer can take. An ordinary constant is a single
// node no matter who reads it.
export function checkInitializers(bodies,algebra,constants,prelude) {
  const roots = new Map(constants.map(sig=>[bodies.get(sig.id),sig]))
  const operations = new Map(algebra.operations.map(op=>[op.id,{operation:op.id}]))
  const methods = new Map()
  for (const [sig,body] of bodies) if (sig.provider) {
    if (!methods.has(sig.provider)) methods.set(sig.provider,new Map())
    methods.get(sig.provider).set(sig.provider.service+'.'+sig.id,body)
  }

  let budget = repeatAllowance
  for (const body of bodies.values()) budget += allowancePerReference*body.calls.length

  // Intern immutable types, dictionaries and installations. In particular
  // a provider never acquires a second parent.
  const types = new Map(), entries = new Map()
  let next = 0, spent = 0, repeating = false
  const ids = list=>list.map(t=>t?.id)
  function charge(n) { if (repeating) spent += n }
  function instantiate(t,vars,memo) {
    return foldType(t,(part,args)=>{
      const head = vars.get(part.name)
      if (head && !args.length) return head
      const name = head?.name ?? part.name
      if (head) appendAll(args,head.args)
      const key = JSON.stringify([name,ids(args)])
      if (!types.has(key)) {
        types.set(key,{id:next++,name,args})
        charge(1+args.length)
      }
      return types.get(key)
    },memo)
  }
  function construct(head,dependencies,type) {
    if (!entries.has(head)) entries.set(head,new Map())
    const table = entries.get(head)
    const key = JSON.stringify([type?.id,ids(dependencies)])
    if (!table.has(key)) {
      table.set(key,{id:next++,head,dependencies,type})
      charge(1+dependencies.length)
    }
    return table.get(key)
  }
  function bind(proof,given,vars) {
    const memo = new Map()
    return dictionary(proof,given,(site,resolution,dependencies)=>{
      const type = resolution && instantiate(resolution.t,vars,memo)
      return construct(resolution?.impl ?? resolution?.rule ?? site.key,dependencies,type)
    })
  }

  const nodes = [], calls = new Map(), ordinary = new Map(), instances = new Map()
  const unknown = new Map()
  function enter(body,scope,given,vars,origin) {
    if (!calls.has(body)) calls.set(body,new Map())
    const known = calls.get(body)
    const keyOf = ()=>JSON.stringify([origin?.id,scope?.id,ids(given),Array.from(vars,([k,t])=>[k,t?.id])])
    let key = keyOf()
    if (!known.has(key) && known.size && spent >= budget) {
      // Forget the arguments but still follow every direct reference. This
      // call selects no method that depends on them, so it only reports
      // paths shared by all its instances. Each body has one such node
      // per active constant, so the remaining traversal is finite.
      scope = undefined
      given = []
      vars = unknown
      key = keyOf()
    }
    if (!known.has(key)) {
      const node = {body,owner:body.owner,scope,given,vars,origin,repeated:known.size>0,to:[]}
      known.set(key,node)
      nodes.push(node)
      if (node.repeated) spent += 1+given.length+vars.size
    }
    return known.get(key)
  }

  function read(sig,given,vars,origin) {
    const body = bodies.get(sig.id)
    if (!sig.requirements.length) {
      if (!ordinary.has(sig)) ordinary.set(sig,enter(body,undefined,[],unknown))
      return ordinary.get(sig)
    }
    // A constrained constant obtains its dictionaries at the read. Keep
    // that instance private to the constants being initialized. Re-entering
    // any active instance reads the same unfinished constant cell.
    for (let p=origin;p;p=p.parent) if (p.sig===sig) return p.node
    if (spent >= budget) {
      origin = undefined
      given = []
      vars = unknown
    }
    const key = JSON.stringify([origin?.id,sig.id,ids(given),Array.from(vars,([k,t])=>[k,t?.id])])
    if (!instances.has(key)) {
      const instance = {sig,parent:origin,id:next++}
      instances.set(key,instance)
      instance.node = enter(body,undefined,given,vars,instance)
    }
    return instances.get(key).node
  }

  function step(node) {
    const {body,scope,given,vars,origin} = node
    function link(to) {
      node.to.push(to)
      charge(1)
    }
    function visit(body,scope,given,vars) {
      if (!body) return
      link(roots.has(body) ? read(roots.get(body),given,vars,origin) : enter(body,scope,given,vars,origin))
    }
    // Only generate is followed through evidence with no written
    // implementation, as at run time, where a built-in container does not
    // call a payload's own <> or traverse methods.
    function invoke(operation,scope,[receiver,...args],vars) {
      if (!receiver) return
      const {head,dependencies,type} = receiver
      const sig = head.signatures?.get(operation)
      if (sig) {
        const actual = new Map(vars)
        head.slots.forEach((s,i)=>actual.set(s.name,type.args[i]))
        const required = dependencies.slice(0,head.requirements.length)
        visit(bodies.get(sig),scope,[...required,...args],actual)
      } else if (operation==='generate' || algebra.externalReads.has(operation)) {
        // A derived generator or JSON reader shares one node per dictionary.
        if (head.fields) visit(head,scope,dependencies,unknown)
        else visit(operations.get(operation),scope,dependencies,unknown)
      }
    }
    if (body.operation) {
      for (const child of given) invoke(body.operation,scope,[child],unknown)
      return
    }
    if (body.fields) {
      const slots = new Map(body.vars.map((name,i)=>[name,given[i]?.type]))
      for (const field of body.fields) invoke(body.method,scope,[bind(field,given,slots)],unknown)
      return
    }
    const installed = new Map()
    const lexical = body.library && prelude ? prelude : bodies
    for (const {callee,node:site,supplies,service,vars:solved} of body.calls) {
      // Synthetic capability edges cover even unused provider methods.
      if (callee.provider) continue
      // supplied records the state call before any enclosed expression.
      if (supplies && !installed.has(supplies))
        installed.set(supplies,construct(supplies,[installed.get(supplies.outer) ?? scope]))
      const local = installed.get(supplies) ?? scope
      const actual = new Map()
      for (const [name,t] of solved || []) actual.set(name,instantiate(t,vars))
      const proofs = (site?.proofs || []).map(p=>bind(p,given,vars))
      if (service) {
        // Enter the selected method with its own installation, including
        // all simultaneous bindings.
        const from = installation(local,service)
        if (from) visit(methods.get(from.head.local.get(service))?.get(callee),from,proofs,actual)
      } else if (operations.has(callee) && (site?.kind==='binary' || !lexical.has(callee)))
        invoke(callee,local,proofs,actual)
      else visit(lexical.get(callee) ?? prelude?.get(callee),local,proofs,actual)
    }
  }

  for (const sig of constants) {
    const given = algebra.exportProofs(sig).map(p=>p && bind(p,[],unknown))
    read(sig,given,unknown)
  }
  // Ordinary entry points may be the only callers of a constrained constant.
  if (constants.some(sig=>sig.requirements.length)) {
    for (const [id,body] of bodies) if (typeof id==='string' && !roots.has(body))
      enter(body,undefined,[],unknown)
  }
  // Constants precede the instances of constrained ones in diagnostics.
  const report = ()=>reportCycle(nodes,[...Array.from(ordinary,([sig,node])=>({sig,node})),...instances.values()])
  let expanded = 0, due = firstReport
  for (const node of nodes) {
    repeating = node.repeated
    step(node)
    // Only the edges and the name are needed once a call is expanded.
    node.body = node.scope = node.given = node.vars = node.origin = undefined
    if (++expanded===due) {
      report()
      due *= 2
    }
  }
  report()
}

// Each installation remembers the nearest supply of a service, so nested
// installations do not search the whole stack again.
function installation(scope,service) {
  const path = []
  let found
  for (let s=scope;s;s=s.dependencies[0]) {
    if (s.head.local.has(service)) { found = s; break }
    if (s.nearest?.has(service)) { found = s.nearest.get(service); break }
    path.push(s)
  }
  if (path.length) (path[0].nearest ??= new Map()).set(service,found)
  return found
}

// Tarjan's algorithm with an explicit stack. Mark the nodes of each strongly
// connected component. A constant inside a closed path reads itself.
function markComponents(nodes) {
  for (const node of nodes) node.index = node.component = undefined
  const open = []
  let count = 0
  for (const start of nodes) {
    if (start.index!==undefined) continue
    const work = [start]
    while (work.length) {
      const node = work.at(-1)
      if (node.index===undefined) {
        node.index = node.low = count++
        node.cursor = 0
        open.push(node)
      }
      if (node.cursor<node.to.length) {
        const to = node.to[node.cursor++]
        if (to.index===undefined) work.push(to)
        else if (!to.component) node.low = Math.min(node.low,to.index)
        continue
      }
      work.pop()
      if (work.length) work.at(-1).low = Math.min(work.at(-1).low,node.low)
      if (node.low!==node.index) continue
      let member
      do {
        member = open.pop()
        member.component = node
      } while (member!==node)
    }
  }
}

function reportCycle(nodes,constants) {
  markComponents(nodes)
  const cells = new Set(constants.map(c=>c.node))
  for (const {sig,node:root} of constants) {
    // Reconstruct a shortest closed path inside the component.
    const queue = [root], previous = new Map()
    for (const from of queue) {
      for (const to of from.to) {
        if (to.component!==root.component || previous.has(to)) continue
        previous.set(to,from)
        queue.push(to)
      }
      if (previous.has(root)) break
    }
    if (!previous.has(root)) continue
    const names = []
    let plain = true
    for (let node=previous.get(root);node!==root;node=previous.get(node)) {
      const {owner} = node
      if (!owner) continue
      if (typeof owner==='string') names.push(owner)
      else if (owner.kind==='provider') names.push(owner.id+'.state')
      else names.push(owner.provider ? owner.provider.id+'.'+owner.id : owner.id)
      if (typeof owner!=='string' || cells.has(node)) plain = false
    }
    names.reverse()
    // Keep the ordinary helper's historical position after "through".
    const path = plain && names.length ? [names.at(-1),sig.id,...names] : [sig.id,...names,sig.id]
    error(sig,'constant initialization cycle through '+path.join(' -> '))
  }
}
