// An inductive upper bound for the reads of an unbounded family of calls.
// Trees are installed supplies over captured parents or solved dictionaries
// over ordered prerequisites. A grammar rule can produce a whole tuple of
// trees, e.g. (Box(x), Box(y)) with (x,y) from ONE earlier invocation.
//
// This walk never supplies a dependency or diagnostic. Concrete enumeration
// can stop when every read in this closed superset already has a witness.
export function closure(precision,work) {
  const classes = new Map(), tuples = new Map(), prefixes = new Map()
  let serial = 0
  function symbol() {
    return {id:serial++,rules:new Map(),uses:[]}
  }
  function add(group,key,produce) {
    if (group.rules.has(key)) return
    group.rules.set(key,produce)
    for (const use of group.uses) work.push(()=>use(produce))
  }

  // Delay unfolding until a call projects a prerequisite or captured
  // parent. Every projection of the same tuple takes the same production.
  class Projection {
    constructor(binding,index,group) {
      this.binding = binding
      this.index = index
      this.group = group
      this.head = group.head
    }
    get dependencies() { throw this }
  }

  function construct(head,dependencies) {
    // Partition by head, distance and phase along the first argument.
    // Retain ALL alternatives in each class, including rules added later.
    // The individual classes also let us forget a relationship when the
    // offset between two projections exceeds the current precision.
    const children = dependencies.map(t=>t?.group)
    const spine = children[0]
    const depth = spine ? Math.min(precision,spine.depth+1) : 0
    const phase = spine ? (spine.phase+1)%precision : 0
    if (!classes.has(head)) classes.set(head,new Map())
    const table = classes.get(head)
    // The first k layers distinguish every finite tree of height < k.
    // Intern their shapes bottom up, including all prerequisite slots.
    const shapes = []
    if (!prefixes.has(head)) prefixes.set(head,new Map())
    const labels = prefixes.get(head)
    for (let i=0;i<precision;i++) {
      const shape = i ? JSON.stringify(children.map(c=>c?.shapes[i-1])) : ''
      if (!labels.has(shape)) labels.set(shape,serial++)
      shapes.push(labels.get(shape))
    }
    const key = [depth,phase,spine?.leaf,shapes.at(-1)].join('/')
    if (!table.has(key)) {
      const group = symbol()
      table.set(key,{...group,head,depth,phase,shapes,leaf:spine?.leaf ?? group.id})
    }
    const group = table.get(key)
    add(group,JSON.stringify(children.map(c=>c?.id)),()=>[{
      group,head,dependencies:children.map(c=>c && new Projection({symbol:c},0,c))
    }])
    return {group,head,dependencies}
  }

  function transform(terms,project) {
    const memo = new Map()
    function visit(t) {
      if (!t) return
      if (!memo.has(t)) memo.set(t,t instanceof Projection ? project(t) :
        {...t,dependencies:t.dependencies.map(visit)})
      return memo.get(t)
    }
    return terms.map(visit)
  }

  function fresh(terms) {
    const bindings = new Map()
    return transform(terms,t=>{
      if (!bindings.has(t.binding)) bindings.set(t.binding,{symbol:t.binding.symbol})
      return new Projection(bindings.get(t.binding),t.index,t.group)
    })
  }

  function expand(terms,step) {
    try {
      step(terms)
    } catch (variable) {
      if (!(variable instanceof Projection)) throw variable
      const {binding} = variable
      function use(produce) {
        const values = produce()
        expand(transform(terms,t=>t.binding===binding ? values[t.index] : t),step)
      }
      binding.symbol.uses.push(use)
      for (const produce of binding.symbol.rules.values()) work.push(()=>use(produce))
    }
  }

  // Canonicalize modulo renaming, including sharing, without serializing
  // the trees behind a nonterminal or duplicating shared subtrees.
  function key(terms) {
    const ids = new Map(), pattern = []
    function visit(t) {
      if (!t) { pattern.push(null); return }
      if (ids.has(t)) { pattern.push(ids.get(t)); return }
      ids.set(t,ids.size)
      if (t instanceof Projection) {
        if (!ids.has(t.binding)) ids.set(t.binding,ids.size)
        pattern.push([t.group.id,t.binding.symbol.id,ids.get(t.binding),t.index])
      } else {
        pattern.push([t.group.id,t.dependencies.length])
        for (const child of t.dependencies) visit(child)
      }
    }
    for (const t of terms) visit(t)
    return JSON.stringify(pattern)
  }

  function state(body,terms) {
    const layers = []
    function trim(t,level) {
      if (!t || t instanceof Projection) return t
      const memo = layers[level] ??= new Map()
      if (memo.has(t)) return memo.get(t)
      const result = level===precision ? new Projection({symbol:t.group},0,t.group) :
        {...t,dependencies:t.dependencies.map(c=>trim(c,level+1))}
      memo.set(t,result)
      return result
    }
    const args = terms.map(t=>trim(t,0))
    // Keep a partial unfolding such as (x, Box(y)) intact while x and y
    // are projections of the same tuple. Once a new layer surrounds the
    // whole tuple, fold it into a production with the previous bindings.
    const exposed = new Set(args.filter(t=>t instanceof Projection).map(t=>t.binding))
    const built = args.filter(t=>t && !(t instanceof Projection))
    let linked = false
    transform(built,t=>{ if (exposed.has(t.binding)) linked = true; return t })
    if (built.length && !linked) {
      const shape = JSON.stringify(built.map(t=>t.group.id))
      if (!tuples.has(body)) tuples.set(body,new Map())
      const family = tuples.get(body)
      if (!family.has(shape)) family.set(shape,symbol())
      const binding = {symbol:family.get(shape)}
      add(binding.symbol,key(built),()=>fresh(built))
      let index = 0
      for (const [i,t] of args.entries()) if (t && !(t instanceof Projection))
        args[i] = new Projection(binding,index++,t.group)
    }
    return {key:key(args),run:step=>expand(args,step)}
  }
  return {construct,state}
}
