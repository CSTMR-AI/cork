import { error } from './source.mjs'
import { appendAll } from './arrays.mjs'
import { dictionary, givenEntry } from './interfaces.mjs'
import { evaluateGoals, foldType } from './types.mjs'

// Follow the proofs attached to references and operators by instances.finish.
// Passing a dictionary to a helper does not itself invoke any operation.
export function inferNeeds(bodies,algebra,bounds) {
  const collect = dependencies(bodies,algebra)
  return new Map([...bounds.keys()].map(sig=>[sig.id,collect(sig)]))
}

export function checkInitializers(bodies,algebra,constants,prelude) {
  const collect = dependencies(bodies,algebra,prelude)
  for (const sig of constants) collect(sig,path=>{
    const names = [sig.id]
    let method = false
    for (let p = path; p; p = p.path) {
      const owner = p.body.owner
      if (!owner) continue // Structural derivation.
      if (typeof owner === 'string') names.push(owner)
      else {
        method = true
        if (owner.kind === 'provider') names.push(owner.id+'.state')
        else names.push(owner.provider ? owner.provider.id+'.'+owner.id : owner.id)
      }
    }
    // Preserve the existing diagnostic for ordinary references.
    const through = method ? names.reverse().join(' -> ') : names[1]
    error(sig,'constant initialization cycle through '+through)
  })
}

function dependencies(bodies,algebra,prelude) {
  const ops = new Set(algebra.operations.map(op=>op.id))
  const methods = new Map()
  for (const sig of bodies.keys()) if (sig.provider) {
    if (!methods.has(sig.provider)) methods.set(sig.provider,new Map())
    methods.get(sig.provider).set(sig.provider.service+'.'+sig.id,sig)
  }

  return function collect(root,onCycle) {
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

    // Each root has its own table. A proof site can be instantiated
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

    // A recursive helper can keep wrapping its previous supply. Reuse only
    // an ancestor installation at this site with the same evidence. Replay
    // unresolved service calls for every new captured environment.
    function capture(parent,site,given) {
      for (let scope = parent; scope.site; scope = scope.parent) {
        if (scope.site !== site || scope.given.length !== given.length ||
            !given.every((entry,i)=>entry === scope.given[i])) continue
        if (!scope.parents.has(parent)) {
          scope.parents.add(parent)
          for (const use of scope.uses) work.push(()=>use(parent))
        }
        return scope
      }
      return {id:next++,site,given,parent,parents:new Set([parent]),uses:[]}
    }

    // Calls in one with share an installation. Its provider state references
    // are recorded before any nested with, so the outer scope is ready first.
    function install(parent,site,frame) {
      if (!site) return parent
      frame.installed ??= new Map()
      if (frame.installed.has(site)) return frame.installed.get(site)
      let scope
      if (onCycle) {
        const outer = site.outer ? frame.installed.get(site.outer) : parent
        scope = capture(outer,site,frame.given)
      } else {
        // Capability inference still considers all methods of every supply.
        const active = new Map(parent.active)
        for (const [service,provider] of site.active) active.set(service,provider)
        scope = {active,id:JSON.stringify([...active.values()].map(p=>p.id).sort())}
      }
      frame.installed.set(site,scope)
      return scope
    }

    // Search outward only until the first binding on each path. A recursive
    // supply graph may revisit a scope before finding that binding.
    function lookup(scope,service,select) {
      const searched = new Set()
      function use(current) {
        if (!current.site || searched.has(current)) return
        searched.add(current)
        const provider = current.site.local.get(service)
        if (provider) return select(provider,current)
        current.uses.push(use)
        for (const parent of current.parents) work.push(()=>use(parent))
      }
      use(scope)
    }

    function visit(body,given,vars,supplies,path) {
      if (!body) return
      if (onCycle && path && body === bodies.get(root.id)) onCycle(path)
      // Match polymorphic recursion by site, but visit every installation
      // separately, including when the same helper installs the same provider.
      const scope = onCycle ? supplies.site : supplies.id
      for (let p = path; p && given.length; p = p.path) {
        if (p.body === body && p.scope === scope && p.given.length === given.length &&
            given.every((entry,i)=>extendsEntry(entry,p.given[i]))) {
          given = recur(given,p.given)
          break
        }
      }
      if (seen(body,given,supplies.id)) return
      const frame = {body,given,scope,path}
      work.push(()=>{
        if (body.fields) {
          const slots = new Map(body.vars.map((name,i)=>[name,given[i]?.type]))
          for (const proof of body.fields) invoke('generate',bind(proof,given,slots),[],new Map(),supplies,frame)
          return
        }
        if (!onCycle) for (const service of body.needs) if (!supplies.active.has(service)) needs.add(service)
        for (const {callee,node,service,supplies:local,vars:solved} of body.calls) {
          // A capability bound covers every method of a supplied provider.
          // Initialization enters its state immediately but only follows the
          // methods selected by service references in the active supply.
          if (onCycle && callee.provider) continue
          const localScope = install(supplies,local,frame)
          const proofs = (node?.proofs || []).map(p=>bind(p,given,vars))
          const actual = new Map()
          for (const [name,t] of solved || []) actual.set(name,typeKey(t,vars))
          // Prelude helpers keep their own lexical scope, even when an
          // application declaration shadows a prelude function or operation.
          const scopeBodies = body.library && prelude ? prelude : bodies
          if (ops.has(callee) && (node?.kind === 'binary' || !scopeBodies.has(callee))) {
            invoke(callee,proofs[0],proofs.slice(1),actual,localScope,frame)
          } else if (service && onCycle) {
            lookup(localScope,service,(provider,context)=>{
              const target = methods.get(provider)?.get(callee)
              visit(bodies.get(target),proofs,actual,context,frame)
            })
          } else {
            const target = service ? methods.get(localScope.active.get(service))?.get(callee) : callee
            visit(scopeBodies.get(target) || prelude?.get(target),proofs,actual,localScope,frame)
          }
        }
      })
    }

    function invoke(operation,receiver,args,vars,supplies,path) {
      if (!receiver) return
      const {impl} = receiver
      const sig = impl?.signatures.get(operation)
      if (!sig && operation !== 'generate') return
      if (seen(receiver,args,supplies.id,operation)) return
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
    visit(bodies.get(root.id),given,new Map(),{active:new Map(),id:'[]'})
    for (const run of work) run()
    return needs
  }
}
