import { dictionary } from './interfaces.mjs'

// Follow the proofs attached to references and operators by instances.finish.
// Passing a dictionary to a helper does not itself invoke any operation.
export function inferNeeds(bodies,operations,bounds) {
  const ops = new Set(operations.map(op=>op.id))
  const methods = new Map()
  for (const sig of bodies.keys()) if (sig.provider) {
    if (!methods.has(sig.provider)) methods.set(sig.provider,new Map())
    methods.get(sig.provider).set(sig.provider.service+'.'+sig.id,sig)
  }

  function collect(root) {
    const needs = new Set(), visited = new Map(), work = []
    const sites = new Map(), entries = new Map()
    const ids = list => list.map(e=>e?.id)

    function seen(target,given,supplies) {
      const key = JSON.stringify([ids(given),[...supplies.values()].map(p=>p.id).sort()])
      if (!visited.has(target)) visited.set(target,new Set())
      if (visited.get(target).has(key)) return true
      visited.get(target).add(key)
      return false
    }

    // Polymorphic recursion may wrap the same proof indefinitely. Share a
    // node once the proof sites reachable in each prerequisite repeat, but
    // retain every edge, including back edges. A later operation can then
    // follow a cycle through different methods without a depth cutoff.
    function retain(proof,implementation,dependencies) {
      if (!sites.has(proof)) sites.set(proof,sites.size)
      const site = sites.get(proof)
      const count = implementation?.requirements.length ?? dependencies.length
      const prerequisites = dependencies.slice(0,count)
      const parents = dependencies.slice(count)
      const key = JSON.stringify([site,prerequisites.map(p=>p?.sites),ids(parents)])
      if (!entries.has(key)) {
        const reachable = new Set([site])
        for (const d of dependencies) if (d) for (const s of d.sites) reachable.add(s)
        entries.set(key,{id:entries.size,sites:[...reachable],implementation,dependencies,edges:new Map(),uses:[]})
      }
      const entry = entries.get(key)
      const edge = JSON.stringify(ids(prerequisites))
      if (!entry.edges.has(edge)) {
        entry.edges.set(edge,prerequisites)
        for (const use of entry.uses) work.push(()=>use(prerequisites))
      }
      return entry
    }

    function visit(owner,given,supplies) {
      const body = bodies.get(owner)
      if (!body || seen(body,given,supplies)) return
      work.push(()=>{
        for (const service of body.needs) if (!supplies.has(service)) needs.add(service)
        for (const {callee,node,service,supplies:local} of body.calls) {
          const scope = local ? new Map([...supplies,...local]) : supplies
          const proofs = (node?.proofs || []).map(p=>dictionary(p,given,retain))
          if (ops.has(callee)) invoke(callee,proofs[0],proofs.slice(1),scope)
          else if (service) visit(methods.get(scope.get(service))?.get(callee),proofs,scope)
          else visit(callee,proofs,scope)
        }
      })
    }

    function invoke(operation,receiver,args,supplies) {
      if (!receiver) return
      const sig = receiver.implementation?.signatures.get(operation)
      // Structural generation visits each field generator in this scope
      // once, even when the evidence graph contains a recursive edge.
      if (!sig && (operation !== 'generate' || seen(receiver,args,supplies))) return
      function use(prerequisites) {
        // Method constraints follow the implementation prerequisites.
        if (sig) visit(sig,[...prerequisites,...args],supplies)
        else for (const child of prerequisites) invoke(operation,child,[],supplies)
      }
      receiver.uses.push(use)
      for (const edge of receiver.edges.values()) work.push(()=>use(edge))
    }

    visit(root,[],new Map())
    for (const run of work) run()
    return needs
  }
  return new Map([...bounds.keys()].map(sig=>[sig.id,collect(sig.id)]))
}
