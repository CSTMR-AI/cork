// What a check decided about declarations that the dependant does not name.
// Impact queries read this record, so they never resolve anything again.
// Expression proofs and linked names already stand on the checked syntax.
// Each entry says that `dependant` rests on `dependency`, both declarations as
// checked. `conservative` marks one that only may.
export function recorder(graph,items,algebra,list) {
  // One entry for each pair and kind, certain if any reason for it is.
  const entries = new Map()
  const add = (dependency,dependant,kind,conservative = false)=>{
    if (!dependency || !dependant || dependency === dependant) return
    if (!entries.has(dependant)) entries.set(dependant,new Map())
    const known = entries.get(dependant)
    if (!known.has(dependency)) known.set(dependency,new Map())
    const kinds = known.get(dependency)
    if (kinds.has(kind)) kinds.get(kind).conservative &&= conservative
    else {
      const entry = {dependency,dependant,kind,conservative}
      kinds.set(kind,entry)
      list.push(entry)
    }
  }
  const written = items.filter(d=>d.kind === 'impl')
  const implementations = new Map(written.map(d=>[d.id+'/'+d.target,d]))
  function proved(proof,dependant,conservative) {
    const seen = new Set(), work = [proof]
    for (const p of work) {
      if (!p || seen.has(p)) continue
      seen.add(p)
      add(implementations.get(p.key),dependant,'dispatch',conservative)
      for (const child of p.dependencies || []) work.push(child)
    }
  }
  // False when the checker has no dictionary for this type.
  function dictionary(id,t,dependant,conservative) {
    try { proved(algebra.dictionary(id,t,dependant),dependant,conservative) }
    catch (e) {
      if (!(e instanceof SyntaxError)) throw e
      return false
    }
    return true
  }

  function tables() {
    for (const m of graph.order) {
      const declared = new Map(m.decls.filter(d=>d.kind === 'table').map(d=>[d.storage.key,d]))
      const last = new Map()
      for (const d of m.decls) if (d.kind === 'migration') {
        add(declared.get(d.keys[0]),d,'declaration')
        add(last.get(d.keys[0]),d,'prerequisite')
        last.set(d.keys[0],d)
      }
    }
  }
  function bounds() {
    const services = new Map(items.filter(d=>d.kind === 'service').map(d=>[d.id,d]))
    for (const [sig,targets] of graph.bounds)
      for (const {granted} of targets) for (const id of granted) add(services.get(id),sig,'type')
  }
  function exports(definitions) {
    const own = new Set(items)
    for (const sig of definitions.keys()) {
      if (!own.has(sig) || sig.kind !== 'sig') continue
      // The dictionaries the checker resolves for a caller outside the language.
      for (const proof of algebra.exportProofs(sig)) proved(proof,sig,false)
    }
  }
  // `cork run` prints the result of main.
  const show = (main,t)=>{ dictionary('Show',t,main,false) }
  function prerequisites() {
    for (const [parent,child] of algebra.prerequisites) add(parent,child,'prerequisite')
  }

  // The listeners for checkLaws over `tree`, a resolved copy of the items.
  function laws(tree) {
    const original = new Map()
    tree.forEach((d,i)=>{
      original.set(d,items[i])
      d.methods?.forEach((method,j)=>original.set(method,items[i].methods[j]))
    })
    // An equation stands for the signature before it.
    let sig
    const signatureOf = new Map()
    for (const d of items) {
      if (d.kind === 'sig') sig = d
      else if (d.kind === 'eq') signatureOf.set(d,sig)
    }
    const used = (law,id,head,conservative)=>
      add(implementations.get(id+'/'+head),original.get(law),'dispatch',conservative)
    const instance = (law,impl,target,selected)=>{
      const dependant = original.get(law)
      // Which of these parts the law's body exercises is not known. The suite
      // can also choose a type without a dictionary, and then any may run.
      if (!dictionary(impl.id,target,dependant,true)) for (const d of written) add(d,dependant,'dispatch',true)
      for (const source of selected) {
        const found = original.get(source)
        add(signatureOf.get(found) ?? found,dependant,'substitution',true)
      }
    }
    return [used,instance]
  }
  return {tables,bounds,exports,show,prerequisites,laws}
}
