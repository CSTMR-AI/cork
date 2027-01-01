import { appendAll } from './arrays.mjs'
import { closure } from './dispatch-closure.mjs'
import { dictionary } from './interfaces.mjs'
import { error } from './source.mjs'
import { evaluateGoals, foldType } from './types.mjs'

// The concrete interpreter interns immutable types, dictionaries and
// installations. In particular a provider never acquires a second parent.
function concrete() {
  const types = new Map(), entries = new Map()
  let next = 0
  const ids = list=>list.map(t=>t?.id)
  function instantiate(t,vars,memo) {
    return foldType(t,(part,args)=>{
      const head = vars.get(part.name)
      if (head && !args.length) return head
      const name = head?.name ?? part.name
      if (head) appendAll(args,head.args)
      const key = JSON.stringify([name,ids(args)])
      if (!types.has(key)) types.set(key,{id:next++,name,args})
      return types.get(key)
    },memo)
  }
  function construct(head,dependencies,type) {
    if (!entries.has(head)) entries.set(head,new Map())
    const table = entries.get(head)
    const key = JSON.stringify([type?.id,ids(dependencies)])
    if (!table.has(key)) table.set(key,{id:next++,head,dependencies,type})
    return table.get(key)
  }
  function state(body,terms,vars) {
    const key = JSON.stringify([ids(terms),Array.from(vars,([k,t])=>[k,t?.id])])
    return {key,run:step=>step(terms)}
  }
  return {construct,state,instantiate}
}

export function checkInitializers(bodies,algebra,constants,prelude) {
  const roots = new Map(constants.map(sig=>[bodies.get(sig.id),sig]))
  const operations = new Map(algebra.operations.map(op=>[op.id,{operation:op.id}]))
  const methods = new Map()
  for (const [sig,body] of bodies) if (sig.provider) {
    if (!methods.has(sig.provider)) methods.set(sig.provider,new Map())
    methods.get(sig.provider).set(sig.provider.service+'.'+sig.id,body)
  }

  const graph = new Map(constants.map(sig=>[sig,new Map()]))
  let changed = false

  // Both traversals execute the same transitions. In the closure proof,
  // type annotations can be erased: finish has already selected every head
  // and givenEntry projects parents using only the ordered dictionary.
  function traversal(root,precision) {
    const work = [], visited = new Map(), reads = new Set()
    const {construct,state,instantiate} = precision ? closure(precision,work) : concrete()
    function bind(proof,given,vars) {
      const memo = new Map()
      return dictionary(proof,given,(site,resolution,dependencies)=>{
        const type = resolution && instantiate?.(resolution.t,vars,memo)
        return construct(resolution?.impl ?? resolution?.rule ?? site.key,dependencies,type)
      })
    }
    function connect(from,to,path) {
      if (precision || !from || graph.get(from).has(to)) return
      graph.get(from).set(to,path)
      changed = true
    }
    function visit(body,scope,given,vars,path,origin=path?.origin) {
      if (!body) return
      if (path && roots.has(body)) {
        const sig = roots.get(body)
        if (!sig.requirements.length) {
          if (origin) reads.add(sig)
          connect(origin,sig,path)
          return
        }
        // A constrained constant obtains its dictionaries at the read.
        // Keep that instance private to this incoming path. Re-entering
        // any active instance reads the same unfinished constant cell.
        for (let p=origin;p;p=p.parent) if ((p.sig ?? p)===sig) {
          reads.add(sig)
          connect(origin,p,path)
          return
        }
        const instance = {sig,id:sig.id,parent:origin,chain:(origin?.chain ?? '')+'/'+sig.id}
        if (!precision) graph.set(instance,new Map())
        connect(origin,instance,path)
        origin = instance
        path = undefined
      }
      const call = state(body,[scope,...given],vars)
      const key = (origin?.chain ?? '')+':'+call.key
      if (!visited.has(body)) visited.set(body,new Set())
      if (visited.get(body).has(key)) return
      visited.get(body).add(key)
      if (body.owner) path = {owner:body.owner,path,origin,vars,given,scope}
      work.push(()=>call.run(([scope,...given])=>step(body,scope,given,vars,path)))
    }

    function step(body,scope,given,vars,path) {
      if (body.service) {
        // Search one installation at a time. Enter the selected method
        // with that installation, including all simultaneous bindings.
        if (!scope) return
        const provider = scope.head.local.get(body.service)
        if (provider) visit(methods.get(provider)?.get(body.callee),scope,given,vars,path)
        else visit(body,scope.dependencies[0],given,vars,path)
        return
      }
      if (body.operation) {
        const [receiver,...args] = given
        if (!receiver) return
        const {head} = receiver
        const sig = head.signatures?.get(body.operation)
        if (sig) {
          const actual = new Map(vars)
          if (instantiate) head.slots.forEach((s,i)=>actual.set(s.name,receiver.type.args[i]))
          const required = receiver.dependencies.slice(0,head.requirements.length)
          visit(bodies.get(sig),scope,[...required,...args],actual,path)
        } else if (body.operation==='generate') {
          if (head.fields) visit(head,scope,receiver.dependencies,vars,path)
          else for (const child of receiver.dependencies) visit(body,scope,[child],new Map(),path)
        }
        return
      }
      if (body.fields) {
        const slots = new Map(body.vars.map((name,i)=>[name,given[i]?.type]))
        for (const field of body.fields)
          visit(operations.get('generate'),scope,[bind(field,given,slots)],new Map(),path)
        return
      }
      const installed = new Map()
      const lexical = body.library && prelude ? prelude : bodies
      for (const call of body.calls) {
        const {callee,node,supplies,service} = call
        // Synthetic capability edges cover even unused provider methods.
        if (callee.provider) continue
        // supplied records the state call before any enclosed expression.
        if (supplies && !installed.has(supplies))
          installed.set(supplies,construct(supplies,[installed.get(supplies.outer) ?? scope]))
        const local = installed.get(supplies) ?? scope
        const actual = new Map()
        if (instantiate) for (const [name,t] of call.vars || []) actual.set(name,instantiate(t,vars))
        const proofs = (node?.proofs || []).map(p=>bind(p,given,vars))
        const op = operations.get(callee)
        const target = service ? call : op && (node?.kind==='binary' || !lexical.has(callee))
          ? op : lexical.get(callee) ?? prelude?.get(callee)
        visit(target,local,proofs,actual,path)
      }
    }
    if (root) {
      const given = algebra.exportProofs(root).map(p=>p && bind(p,[],new Map()))
      visit(bodies.get(root.id),undefined,given,new Map(),undefined,root)
    } else {
      // Ordinary entry points may be the only callers of a constrained
      // constant. No initializer is active until such a call is reached.
      for (const [id,body] of bodies) if (typeof id==='string' && !roots.has(body))
        visit(body,undefined,[],new Map())
    }
    let cursor = 0
    function advance() {
      if (cursor===work.length) return false
      const task = work[cursor]
      work[cursor++] = undefined
      task()
      return true
    }
    return {reads,advance}
  }

  // Interleave all roots so a concrete cycle can be reported even while
  // another initialization is still unfolding. Scheduling affects only
  // the cost of searching, never the validity of an edge or a back edge.
  // A round gives each search time for concrete calls and the extra
  // projections used by the grammar. Neither quantum limits call depth.
  const callsPerRound = 64, projectionsPerRound = 512
  const pending = new Set()
  function searchFrom(root) {
    pending.add({root,exact:traversal(root),precision:2})
  }
  for (const root of constants) searchFrom(root)
  if (constants.some(sig=>sig.requirements.length)) searchFrom()
  while (pending.size) {
    changed = false
    for (const search of pending) {
      const {root,exact} = search
      for (let i=0;i<callsPerRound;i++) {
        if (!exact.advance()) { pending.delete(search); break }
      }
      if (!pending.has(search)) continue
      // Each constrained instance has only one incoming path. Its only
      // exits are a read of an ordinary constant or a repeated active
      // constant. Certify all such destinations, refining if a possible
      // destination has no concrete witness yet.
      const upper = search.upper ??= traversal(root,search.precision++)
      for (let i=0;i<projectionsPerRound;i++) {
        if (upper.advance()) continue
        if ([...upper.reads].every(sig=>exact.reads.has(sig))) pending.delete(search)
        else search.upper = null
        break
      }
    }
    if (changed) reportCycle(graph)
  }
}

// Kosaraju's two passes on constants only. Preserve declaration order for
// diagnostics and reconstruct one closed path inside the first cyclic SCC.
function reportCycle(graph) {
  const reverse = new Map([...graph.keys()].map(sig=>[sig,[]]))
  const seen = new Set(), order = [], components = new Map()
  function* finish(sig) {
    seen.add(sig)
    for (const to of graph.get(sig).keys()) {
      reverse.get(to).push(sig)
      if (!seen.has(to)) yield [to]
    }
    order.push(sig)
  }
  for (const sig of graph.keys()) if (!seen.has(sig)) evaluateGoals(finish,sig)
  for (const sig of order.reverse()) {
    if (components.has(sig)) continue
    const members = [sig]
    components.set(sig,members)
    for (const member of members) for (const from of reverse.get(member)) {
      if (components.has(from)) continue
      components.set(from,members)
      members.push(from)
    }
  }
  for (const [root,edges] of graph) {
    const members = components.get(root)
    if (members.length===1 && !edges.has(root)) continue
    const queue = [root], previous = new Map()
    for (const from of queue) {
      for (const to of graph.get(from).keys()) {
        if (components.get(to)!==members || previous.has(to)) continue
        previous.set(to,from)
        queue.push(to)
      }
      if (previous.has(root)) break
    }
    const names = [root.id]
    let method = false, to = root
    do {
      const from = previous.get(to)
      for (let p=graph.get(from).get(to);p;p=p.path) {
        const {owner} = p
        if (typeof owner==='string') { names.push(owner); continue }
        method = true
        if (owner.kind==='provider') names.push(owner.id+'.state')
        else names.push(owner.provider ? owner.provider.id+'.'+owner.id : owner.id)
      }
      to = from
    } while (to!==root)
    // Keep the ordinary helper's historical position after "through".
    if (!method && names.length>2 && edges.has(root)) {
      names.shift()
      names.push(names[0])
    }
    error(root.sig ?? root,'constant initialization cycle through '+names.reverse().join(' -> '))
  }
}
