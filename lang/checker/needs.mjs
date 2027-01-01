import { error } from './source.mjs'
import { appendAll } from './arrays.mjs'
import { dictionary } from './interfaces.mjs'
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

  return (root,onCycle)=>evaluateGoals(collect,root,onCycle)

  function* collect(root,onCycle,probe) {
    const needs = new Set(), visited = new Map(), work = []
    // A probe shares immutable dictionaries with the traversal it samples,
    // but has its own worklist and visited calls.
    const pool = probe?.pool || {next:0,types:new Map(),embeddings:new Map(),entries:new Map(),probing:new Set()}
    const {types,embeddings,entries} = pool
    const ids = list => list.map(e=>e?.id)

    // Name resolved types without expanding a shared argument tree.
    // The checker has solved every call's variables and selected every
    // implementation. An applied constructor adds its fixed arguments last.
    function typeKey(root,vars,memo) {
      return foldType(root,(t,args)=>{
        const head = vars.get(t.name)
        if (head && !args.length) return head
        const name = head?.name ?? t.name
        if (head) appendAll(args,head.args)
        const key = JSON.stringify([name,ids(args)])
        if (!types.has(key)) {
          // A shrinking receiver cannot embed a taller predecessor.
          let height = 0
          for (const arg of args) height = Math.max(height,arg.height+1)
          types.set(key,{id:types.size,name,args,height})
        }
        return types.get(key)
      },memo)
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
        if (!instances.has(key)) instances.set(key,{id:pool.next++,site,type,dependencies,
          impl:resolution?.impl,rule:resolution?.rule})
        return instances.get(key)
      })
    }

    // A growing type can wrap a whole argument or just one of its
    // components. For example, Generate(List(a)) can become
    // Generate(List(Maybe(a))) without using the former List dictionary.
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
        entry.type !== prior.type && entry.type.height >= prior.type.height &&
        evaluateGoals(embeds,entry.type,prior.type))
    }

    function extendsCall(given,prior) {
      return given.length === prior.length && given.every((entry,i)=>extendsEntry(entry,prior[i]))
    }

    // Observe one unfolding of this body with its actual arguments. Binding
    // the proofs projects inherited operations onto the selected parent.
    // Nested recursive helpers must reach their own fixed points, so only
    // cut growth of bodies already being profiled on this path.
    function* profile(frame) {
      if (!frame.targets) {
        const targets = new Map()
        pool.probing.add(frame.body)
        yield [root,onCycle,{pool,frame,select(site,sig,given) {
          if (!targets.has(site)) targets.set(site,new Map())
          const methods = targets.get(site)
          if (!methods.has(sig)) methods.set(sig,[])
          methods.get(sig).push(given)
        }}]
        pool.probing.delete(frame.body)
        frame.targets = targets
      }
      return frame.targets
    }

    // Compare complete dispatches at each call site. Each receiver and all
    // its method arguments must grow together from a single earlier call.
    // Independent back edges could peel a different number of wrappers off
    // two uses of the very same dictionary.
    function* repeats(frame,prior) {
      const current = yield* profile(frame)
      const previous = yield* profile(prior)
      if (current.size !== previous.size) return false
      for (const [site,methods] of current) {
        const old = previous.get(site)
        if (methods.size !== old?.size) return false
        for (const [sig,calls] of methods) {
          const earlier = old.get(sig)
          if (!earlier || !calls.every(call=>earlier.some(other=>extendsCall(call,other)))) return false
        }
      }
      return true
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
      // Probes can read existing installations but must not attach parents
      // or subscribe to later updates in the enclosing traversal.
      if (probe) return {id:pool.next++,site,parents:[parent]}
      for (let scope = parent; scope.site; scope = scope.parent) {
        if (scope.site !== site || scope.given.length !== given.length ||
            !given.every((entry,i)=>entry === scope.given[i])) continue
        if (!scope.parents.has(parent)) {
          scope.parents.add(parent)
          for (const use of scope.uses) work.push(()=>use(parent))
        }
        return scope
      }
      return {id:pool.next++,site,given,parent,parents:new Set([parent]),uses:[]}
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
        if (!probe) current.uses.push(use)
        for (const parent of current.parents) work.push(()=>use(parent))
      }
      use(scope)
    }

    function visit(body,given,vars,supplies,path) {
      if (!body || (probe && !given.length)) return
      if (!probe && onCycle && path && body === bodies.get(root.id)) onCycle(path)
      // Match polymorphic recursion by site, but visit every installation
      // separately, including when the same helper installs the same provider.
      const scope = onCycle ? supplies.site : supplies.id
      work.push(function* () {
        let frame = {body,given,vars,supplies,scope,path}
        for (let p = path; p && given.length; p = p.path) {
          if (p.body !== body || p.scope !== scope || !extendsCall(given,p.given)) continue
          if (pool.probing.has(body)) return
          const same = given.every((entry,i)=>entry === p.given[i])
          if (!same && !(yield* repeats(frame,p))) continue
          // Reuse a whole instantiation. A new provider installation still
          // needs its own walk with the bindings captured at that installation.
          if (probe || p.supplies === supplies) return
          if (same) break
          given = p.given
          vars = p.vars
          frame = {body,given,vars,supplies,scope,path}
          break
        }
        if (seen(body,given,supplies.id)) return
        if (body.fields) {
          const slots = new Map(body.vars.map((name,i)=>[name,given[i]?.type]))
          for (const proof of body.fields) invoke('generate',bind(proof,given,slots),[],new Map(),supplies,frame,proof)
          return
        }
        if (!probe && !onCycle) for (const service of body.needs) if (!supplies.active.has(service)) needs.add(service)
        for (const {callee,node,service,supplies:local,vars:solved} of body.calls) {
          // A capability bound covers every method of a supplied provider.
          // Initialization enters its state immediately but only follows the
          // methods selected by service references in the active supply.
          if (onCycle && callee.provider) continue
          const localScope = install(supplies,local,frame)
          // Calls without evidence cannot forward a prerequisite, but
          // their installations may be needed by a later nested call.
          if (probe && !node?.proofs?.length) continue
          const proofs = (node?.proofs || []).map(p=>bind(p,given,vars))
          const actual = new Map()
          for (const [name,t] of solved || []) actual.set(name,typeKey(t,vars))
          // Prelude helpers keep their own lexical scope, even when an
          // application declaration shadows a prelude function or operation.
          const scopeBodies = body.library && prelude ? prelude : bodies
          if (ops.has(callee) && (node?.kind === 'binary' || !scopeBodies.has(callee))) {
            invoke(callee,proofs[0],proofs.slice(1),actual,localScope,frame,node)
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

    function invoke(operation,receiver,args,vars,supplies,path,site) {
      if (!receiver) return
      const {impl} = receiver
      const sig = impl?.signatures.get(operation)
      if (!sig && operation !== 'generate') return
      if (probe && sig) probe.select(site,sig,[receiver,...args])
      if (seen(receiver,args,supplies.id,operation)) return
      if (sig) impl.slots.forEach((s,i)=>vars.set(s.name,receiver.type.args[i]))
      work.push(()=>{
        const {dependencies} = receiver
        // Method constraints follow the implementation prerequisites.
        if (sig) {
          const given = [...dependencies.slice(0,impl.requirements.length),...args]
          visit(bodies.get(sig),given,vars,supplies,path)
        } else if (receiver.rule) visit(receiver.rule,dependencies,vars,supplies,path)
        else for (const child of dependencies) invoke(operation,child,[],new Map(),supplies,path,site)
      })
    }

    if (probe) {
      const {body,given,vars,supplies} = probe.frame
      visit(body,given,vars,supplies)
    } else {
      const given = algebra.exportProofs(root).map(p=>p && bind(p,[],new Map()))
      visit(bodies.get(root.id),given,new Map(),{active:new Map(),id:'[]'})
    }
    // Only body visits can request another traversal. Drive nested probes
    // on the goal stack, even for a long chain of recursive helpers.
    for (const run of work) {
      const goals = run()
      if (goals) yield* goals
    }
    return needs
  }
}
