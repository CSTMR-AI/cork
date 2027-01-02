import { appendAll } from './arrays.mjs'
import { dictionary, givenEntry } from './interfaces.mjs'
import { evaluateGoals, foldType } from './types.mjs'

const stepLimit = 10000

// Follow the proofs attached to references and operators by instances.finish.
// Passing a dictionary to a helper does not itself invoke any operation.
// complete says that every body declares the services it uses. Operations
// declare none, so no implementation can then use one.
export function inferNeeds(bodies,algebra,bounds,complete = false) {
  const ops = new Set(algebra.operations.map(op=>op.id))
  const methods = new Map()
  for (const sig of bodies.keys()) if (sig.provider) {
    if (!methods.has(sig.provider)) methods.set(sig.provider,new Map())
    methods.get(sig.provider).set(sig.provider.service+'.'+sig.id,sig)
  }

  // The methods an operation could dispatch to, whatever their types.
  const implementations = new Map()
  for (const [key,body] of bodies) if (key.implementation) {
    if (!implementations.has(key.id)) implementations.set(key.id,[])
    implementations.get(key.id).push(body)
  }

  const scopeOf = supplies=>JSON.stringify([...supplies.values()].map(p=>p.id).sort())

  // No fewer services than collect finds, without looking at types. Calls and
  // providers resolve as they do there, so when complete it finds no more.
  function possible(root) {
    const needs = new Set(), seen = new Map(), work = []
    const reach = (body,supplies)=>{
      if (!body) return
      const key = scopeOf(supplies)
      if (!seen.has(body)) seen.set(body,new Set())
      if (seen.get(body).has(key)) return
      seen.get(body).add(key)
      work.push([body,supplies])
    }
    reach(bodies.get(root.id),new Map())
    for (const [body,supplies] of work) {
      for (const service of body.needs) if (!supplies.has(service)) needs.add(service)
      for (const {callee,service,supplies:local} of body.calls) {
        const scope = local ? new Map([...supplies,...local.active]) : supplies
        if (ops.has(callee)) for (const target of implementations.get(callee) || []) reach(target,scope)
        else reach(bodies.get(service ? methods.get(scope.get(service))?.get(callee) : callee),scope)
      }
    }
    return needs
  }

  // Follow types and proofs, until every service in wanted is found. Growing
  // type arguments can keep this going, so the number of steps is limited.
  function collect(root,wanted) {
    const needs = new Set(), visited = new Map(), work = []
    const entries = new Map()
    let next = 0
    const ids = list => list.map(e=>e?.id)

    // Name resolved types without expanding a shared argument tree.
    // The checker has solved every call's variables and selected every
    // implementation. An applied constructor adds its fixed arguments last.
    const types = new Map()
    function typeKey(root,vars,memo) {
      return foldType(root,(t,args)=>{
        const head = vars.get(t.name)
        if (head && !args.length) return head
        const name = head?.name ?? t.name
        if (head) appendAll(args,head.args)
        const key = JSON.stringify([name,ids(args)])
        if (!types.has(key)) types.set(key,{id:types.size,name,args})
        return types.get(key)
      },memo)
    }

    // A wrapper can permute operations as it forwards to its prerequisites.
    // Partition growing dictionaries by the implementations reachable from
    // each operation before tying a recursive knot. Otherwise two uses of
    // the same dictionary can independently choose different wrapper depths.
    // Sets of method identities are finite even when argument types grow.
    const methodIds = new Map()
    function dispatch(impl,dependencies) {
      if (!impl) return
      const targets = new Map()
      for (const [op,sig] of impl.signatures) {
        if (!methodIds.has(sig)) methodIds.set(sig,methodIds.size)
        const reached = new Set([methodIds.get(sig)])
        for (const {callee,node} of bodies.get(sig)?.calls || []) {
          const proof = node?.proofs?.[0]
          if (!ops.has(callee) || !proof?.given) continue
          const child = givenEntry(proof,dependencies)
          for (const id of child?.targets?.get(callee) || []) reached.add(id)
        }
        targets.set(op,[...reached].sort((a,b)=>a-b))
      }
      return targets
    }

    // Each export has its own table. A proof site can be instantiated
    // many times, including with arguments absent from its prerequisites.
    function bind(proof,given,vars) {
      const memo = new Map()
      return dictionary(proof,given,(site,resolution,dependencies)=>{
        if (!entries.has(site)) entries.set(site,new Map())
        const instances = entries.get(site)
        const type = resolution && typeKey(resolution.t,vars,memo)
        const key = JSON.stringify([type?.id,ids(dependencies)])
        if (!instances.has(key)) {
          const targets = dispatch(resolution?.impl,dependencies)
          instances.set(key,{id:next++,site,type,dependencies,impl:resolution?.impl,rule:resolution?.rule,
            targets,profile:targets && JSON.stringify([...targets])})
        }
        return instances.get(key)
      })
    }

    // A growing type can wrap a whole argument or just one of its
    // components. For example, Generate(List(a)) can become
    // Generate(List(Maybe(a))) without using the former List dictionary.
    const embeddings = new Map()
    function* embeds(actual,prior) {
      if (actual === prior) return true
      const key = actual.id+'/'+prior.id
      if (embeddings.has(key)) return embeddings.get(key)
      let grows = actual.name === prior.name && actual.args.length === prior.args.length
      for (let i=0;grows && i<actual.args.length;i++)
        grows = yield [actual.args[i],prior.args[i]]
      for (const arg of actual.args) {
        if (grows) break
        grows = yield [arg,prior]
      }
      embeddings.set(key,grows)
      return grows
    }

    function extendsEntry(entry,prior) {
      return entry === prior || (entry?.type && prior?.type && entry.site === prior.site &&
        entry.profile === prior.profile && entry.type !== prior.type && evaluateGoals(embeds,entry.type,prior.type))
    }

    // Only close a polymorphically recursive call when the entire argument
    // vector repeats or grows along that path. A shrinking receiver and a
    // growing method argument describe finite dispatch. Never add back edges
    // to an interned dictionary shared with another invocation.
    function recur(given,previous) {
      return given.map((entry,i)=>{
        const prior = previous[i]
        if (prior === entry) return entry
        if (!prior.edges) return {...entry,id:next++,edges:new Map(),uses:[]}
        const key = JSON.stringify(ids(entry.dependencies))
        if (!prior.edges.has(key)) {
          prior.edges.set(key,entry.dependencies)
          for (const use of prior.uses) work.push(()=>use(entry.dependencies))
        }
        return prior
      })
    }

    function seen(target,given,scope,operation) {
      const key = JSON.stringify([operation,ids(given),scope])
      if (!visited.has(target)) visited.set(target,new Set())
      if (visited.get(target).has(key)) return true
      visited.get(target).add(key)
      return false
    }
    function visit(body,given,vars,supplies,path) {
      if (!body) return
      const scope = scopeOf(supplies)
      for (let p = path; p && given.length; p = p.path) {
        if (p.body === body && p.scope === scope && p.given.length === given.length &&
            given.every((entry,i)=>extendsEntry(entry,p.given[i]))) {
          given = recur(given,p.given)
          break
        }
      }
      if (seen(body,given,scope)) return
      const frame = {body,given,scope,path}
      work.push(()=>{
        if (body.fields) {
          const slots = new Map(body.vars.map((name,i)=>[name,given[i]?.type]))
          for (const proof of body.fields) invoke('generate',bind(proof,given,slots),[],new Map(),supplies,frame)
          return
        }
        for (const service of body.needs) if (!supplies.has(service)) needs.add(service)
        for (const {callee,node,service,supplies:local,vars:solved} of body.calls) {
          const localScope = local ? new Map([...supplies,...local.active]) : supplies
          const proofs = (node?.proofs || []).map(p=>bind(p,given,vars))
          const actual = new Map()
          for (const [name,t] of solved || []) actual.set(name,typeKey(t,vars))
          if (ops.has(callee)) invoke(callee,proofs[0],proofs.slice(1),actual,localScope,frame)
          else {
            const target = service ? methods.get(localScope.get(service))?.get(callee) : callee
            visit(bodies.get(target),proofs,actual,localScope,frame)
          }
        }
      })
    }

    function invoke(operation,receiver,args,vars,supplies,path) {
      if (!receiver) return
      const {impl} = receiver
      const sig = impl?.signatures.get(operation)
      if (!sig && operation !== 'generate') return
      if (seen(receiver,args,scopeOf(supplies),operation)) return
      if (sig) impl.slots.forEach((s,i)=>vars.set(s.name,receiver.type.args[i]))
      function use(dependencies) {
        // Method constraints follow the implementation prerequisites.
        if (sig) {
          const given = [...dependencies.slice(0,impl.requirements.length),...args]
          visit(bodies.get(sig),given,vars,supplies,path)
        } else if (receiver.rule) visit(receiver.rule,dependencies,vars,supplies,path)
        else for (const child of dependencies) invoke(operation,child,[],new Map(),supplies,path)
      }
      work.push(()=>use(receiver.dependencies))
      if (receiver.edges) {
        receiver.uses.push(use)
        for (const edge of receiver.edges.values()) work.push(()=>use(edge))
      }
    }

    const given = algebra.exportProofs(root).map(p=>p && bind(p,[],new Map()))
    visit(bodies.get(root.id),given,new Map(),new Map())
    for (let step = 0;step < work.length && step < stepLimit;step++) {
      if (wanted.every(service=>needs.has(service))) break
      work[step]()
    }
    return needs
  }
  // A bound that admits every possible service needs no closer look. Otherwise
  // an incomplete program is already rejected, and the closer look only chooses
  // which error to report.
  return new Map([...bounds].map(([sig,targets])=>{
    const all = possible(sig)
    const refused = [...all].filter(service=>targets.some(({granted})=>!granted.includes(service)))
    return [sig.id,refused.length && !complete ? collect(sig,refused) : all]
  }))
}
