import { textValue } from '../checker/source.mjs'

const claims = new Set(['law','test','contract'])
// Declarations and the edges between them, taken from checked sources.
// An edge runs from a dependency to the declaration that depends on it.
export function impactGraph(checked) {
  const nodes = new Map(), edges = new Map(), seen = new Set()
  const impls = new Map(), constructors = new Map(), operations = new Map()
  const modules = []
  for (const {graph} of checked) for (const m of graph.order) {
    if (seen.has(m.name)) continue
    seen.add(m.name)
    modules.push({m,graph,name:key=>graph.origins.get(key) ?? key})
  }

  const shared = new Map()
  const at = (kind,name)=>shared.get(kind+' '+name) ?? name
  function node(name,kind,m,d,info) {
    let id = name
    // Test and law titles are free text, so they may collide. Number them in
    // order, so a comment above one does not rename it.
    if (claims.has(kind)) for (let n=2; nodes.has(id); n++) id = name+' #'+n
    // A type may share its name with a service or an interface.
    else if (nodes.has(id)) {
      id = name+' ('+kind+')'
      shared.set(kind+' '+name,id)
    }
    const entry = {name:id,kind,file:m.file,line:d.line,column:d.column,needs:[],...info,parts:[d]}
    nodes.set(id,entry)
    return entry
  }
  function edge(from,to,kind,conservative = false) {
    if (from === to) return
    if (!edges.has(from)) edges.set(from,new Map())
    const targets = edges.get(from), current = targets.get(to)
    if (!current || current.conservative && !conservative) targets.set(to,{to,kind,conservative})
  }

  // Name every declaration before looking for references to any of them.
  const bodies = [], views = new Map(), migrations = new Map()
  for (const {m,name} of modules) {
    const own = d=>m.name+'.'+d
    for (const d of m.decls) {
      const add = (id,kind,info,part = d)=>{
        const entry = node(id,kind,m,part,info)
        bodies.push({entry,value:part,m,name})
        return entry
      }
      if (d.kind === 'sig') {
        add(name(d.id),d.type.name === 'Fn' ? 'function' : 'constant',{needs:d.needs.map(name)})
      } else if (d.kind === 'data' || d.kind === 'error') {
        const {name:id} = add(name(d.id),'type')
        for (const c of d.constructors || []) constructors.set(c.id,id)
      } else if (d.kind === 'service' || d.kind === 'interface') {
        const plain = name(d.id)
        const {name:id} = add(plain,d.kind,{},{...d,methods:d.methods.filter(op=>op.kind !== 'law')})
        for (const op of d.methods) {
          if (op.kind === 'law') {
            const law = add(plain+' '+textValue(op.title),'law',{},op)
            if (d.kind === 'interface') {
              if (!operations.has(d.id)) operations.set(d.id,[])
              operations.get(d.id).push(law.name)
            }
          } else if (d.kind === 'service') {
            add(plain+'.'+op.id,'operation',{needs:[plain]},op)
            edge(id,plain+'.'+op.id,'type')
          } else edge(id,name(op.id),'type')
        }
      } else if (d.kind === 'foreign') {
        for (const op of d.methods) add(name(op.id),'foreign',{needs:op.needs.map(name),specifier:textValue(d.path)},op)
      } else if (d.kind === 'table') {
        node(m.name+'.'+name(d.id).split('.').at(-1),'table',m,d)
      } else if (d.kind === 'view') {
        const id = name(d.id), table = m.name+'.'+d.table
        node(id,'view',m,d)
        views.set(d.id,id)
        edge(table,id,'data',true)
      } else if (d.kind === 'migration') {
        const table = d.keys[0]
        const entry = add(table+' migration '+d.version,'migration')
        if (!migrations.has(table)) migrations.set(table,[])
        migrations.get(table).push(entry.name)
        edge(entry.name,table,'data',true)
      } else if (d.kind === 'provider') {
        add(name(d.id),'provider',{needs:d.needs.map(name)})
      } else if (d.kind === 'impl') {
        const id = own(name(d.id).split('.').at(-1)+'('+name(d.target).split('.').at(-1)+')')
        add(id,'implementation')
        impls.set(d.id+'/'+d.target,id)
      } else if (d.kind === 'test' || d.kind === 'law') {
        add(own(textValue(d.title)),d.kind)
      } else if (d.kind === 'contract') {
        const service = name(d.id)
        add(service+'['+d.bindings.map(b=>name(b.provider)).join(', ')+']','contract',{service})
      }
    }
    // Equations belong to the signature that precedes them.
    for (const d of m.decls) if (d.kind === 'eq') {
      const entry = nodes.get(name(d.id))
      entry.parts.push(d)
      bodies.push({entry,value:d,m,name})
    }
  }
  for (const {m,name} of modules) for (const item of m.exports.values())
    if (item.d.kind === 'data' && item.owner === m)
      for (const c of item.d.constructors) constructors.set(c.id,at('type',name(item.d.id)))

  function proofs(roots,to) {
    const visited = new Set(), work = [...roots]
    while (work.length) {
      const proof = work.pop()
      if (visited.has(proof)) continue
      visited.add(proof)
      // A `given` proof is chosen by a caller, which carries the edge.
      if (impls.has(proof.key)) edge(impls.get(proof.key),to,'dispatch')
      for (const child of proof.dependencies || []) work.push(child)
    }
  }
  // Writes make the table's contents depend on the writer. A test's own
  // writes stay in its simulated database.
  function storage(x,{name,kind}) {
    const {key,op} = x.storage
    if (op === 'read') {
      const view = views.get(x.callee.value.id)
      edge(view ?? key,name,'data',true)
    } else if (!claims.has(kind) && kind !== 'migration') edge(name,key,'data',true)
    // A change to the table declaration itself reaches its writers.
    if (op !== 'read') edge(key,name,'declaration')
    for (const id of op === 'migrate' ? migrations.get(key) || [] : []) edge(id,name,'call')
  }
  function references({entry,value,name}) {
    const to = entry.name, visited = new Set(), work = [value]
    const uses = (id,kind,conservative)=>{ if (nodes.has(id)) edge(id,to,kind,conservative) }
    while (work.length) {
      const x = work.pop()
      if (!x || typeof x !== 'object' || visited.has(x)) continue
      visited.add(x)
      if (x.kind === 'call' && x.storage) storage(x,entry)
      if (x.kind === 'ref' && x.ref) {
        const target = nodes.get(x.ref)
        if (target?.kind === 'foreign') uses(x.ref,'foreign',true)
        else if (target) uses(x.ref,'call')
        else for (const [key,type] of constructors) if (name(key) === x.ref) uses(type,'type')
      }
      if (x.kind === 'ref' && x.id) for (const [key,op] of interfaceOperations) if (key === x.id) uses(op,'type')
      if (x.name && x.args) uses(constructors.get(x.name) ?? at('type',name(x.name)),'type')
      if (x.provider) uses(name(x.provider),'supply')
      for (const id of x.needs || []) uses(at('service',name(id)),'type')
      for (const id of x.fails || []) uses(at('type',name(id)),'type')
      for (const r of x.requirements || x.parents || []) uses(at('interface',name(r.id)),'type')
      if (x.proofs) proofs(x.proofs,to)
      for (const [key,child] of Object.entries(x))
        if (!['effects','inferred','proofs'].includes(key)) work.push(child)
    }
  }
  const interfaceOperations = new Map()
  for (const {m,name} of modules) for (const d of m.decls) if (d.kind === 'interface')
    for (const op of d.methods) if (op.kind === 'sig') interfaceOperations.set(op.id,at('interface',name(d.id)))

  for (const body of bodies) references(body)
  for (const {m,name} of modules) for (const d of m.decls) {
    if (d.kind === 'provider') {
      const service = name(d.service), id = name(d.id)
      edge(at('service',service),id,'type')
      // A caller of the operation does not say which provider will run.
      for (const op of d.methods) edge(id,service+'.'+op.id,'dispatch',true)
    }
    if (d.kind === 'impl') {
      const id = impls.get(d.id+'/'+d.target)
      edge(at('interface',name(d.id)),id,'type')
      edge(at('type',name(d.target)),id,'type')
      for (const law of operations.get(d.id) || []) edge(id,law,'dispatch')
    }
    if (d.kind === 'contract') {
      const service = name(d.id)
      const contract = [...nodes.values()].find(n=>n.kind === 'contract' && n.parts[0] === d)
      for (const n of nodes.values())
        if (n.kind === 'law' && n.name.startsWith(service+' ')) edge(n.name,contract.name,'law')
    }
  }
  return {nodes,edges}
}

// Breadth first in name order, so a path is the shortest and never varies.
function walk(edges,roots,certain) {
  const paths = new Map(roots.map(name=>[name,[{name,edge:'changed'}]]))
  for (const name of paths.keys()) {
    const targets = [...edges.get(name)?.values() || []].sort((a,b)=>a.to < b.to ? -1 : 1)
    for (const {to,kind,conservative} of targets)
      // Sharing a table does not make one writer depend on another.
      if ((kind !== 'declaration' || roots.includes(name)) &&
          !(certain && conservative) && !paths.has(to)) paths.set(to,[...paths.get(name),{name:to,edge:kind}])
  }
  return paths
}

// An item is conservative only when no path of certain edges reaches it.
export function affected({edges},roots) {
  const certain = walk(edges,roots,true), every = walk(edges,roots,false)
  const result = new Map()
  for (const [name,path] of every)
    result.set(name,{path:certain.get(name) || path,conservative:!certain.has(name)})
  for (const name of roots) result.delete(name)
  return result
}
