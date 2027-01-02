import { textValue } from '../checker/source.mjs'
import { checkLaws } from '../checker/law-check.mjs'
import { resolved } from '../checker/resolved.mjs'
import { resolve } from '../checker/types.mjs'

const claims = new Set(['law','test','contract'])
// When two declarations share a name, the first kind here keeps it and the
// others add their kind, whatever order the source puts them in.
// Claims come last, since their titles are free text.
const ranks = ['function','constant','operation','foreign','provider','table','view','type',
  'implementation','interface','service','migration','transaction','law','test','contract']

// Declarations and the edges between them, taken from checked sources.
// An edge runs from a dependency to the declaration that depends on it.
// What a name means is the checker's answer, never a guess made here.
export function impactGraph(checked) {
  const nodes = new Map(), edges = new Map()
  // Each checked root has its own syntax objects for a shared module. All of
  // them are read, and a declaration's place in its module identifies it.
  const modules = []
  for (const {graph} of checked) for (const m of graph.order)
    modules.push({m,graph,name:key=>graph.origins.get(key) ?? key})

  // Every declaration gets its identity here, before any edge exists. An
  // entry is found again by what refers to it, never by its report name.
  const entries = [], index = new Map(), ids = new Map(), declared = new Map()
  const views = new Map(), migrations = new Map(), operations = new Map(), serviceLaws = new Map()
  const signatures = new Map()
  const listAt = (map,key)=>{
    if (!map.has(key)) map.set(key,[])
    return map.get(key)
  }
  for (const module of modules) {
    const {m,name} = module, own = d=>m.name+'.'+d
    for (const d of m.decls) {
      const add = (base,kind,keys = [],info = {},decl = d,part = decl)=>{
        const at = decl === d ? d.checkIndex : d.checkIndex+':'+d.methods.indexOf(decl)
        const known = declared.get(at)
        if (known) {
          known.copies.push({decl,part,module})
          return known
        }
        const entry = {base,kind,keys,info,decl,part,module,copies:[{decl,part,module}]}
        declared.set(at,entry)
        entries.push(entry)
        return entry
      }
      if (d.kind === 'sig') {
        const kind = d.type.name === 'Fn' ? 'function' : 'constant'
        add(name(d.id),kind,['value '+name(d.id)],{needs:d.needs.map(name)})
      } else if (d.kind === 'data' || d.kind === 'error') {
        // Constructors are values, and share no names with types. An error
        // is its own constructor.
        const made = d.kind === 'error' ? [d] : d.constructors || []
        add(name(d.id),'type',['type '+name(d.id),...made.map(c=>'value '+name(c.id))])
      } else if (d.kind === 'service' || d.kind === 'interface') {
        const plain = name(d.id)
        add(plain,d.kind,[d.kind+' '+plain],{},d,{...d,methods:d.methods.filter(op=>op.kind !== 'law')})
        for (const op of d.methods) {
          if (op.kind === 'law') {
            const law = add(plain+' '+textValue(op.title),'law',[],{},op)
            const laws = listAt(d.kind === 'interface' ? operations : serviceLaws,plain)
            if (!laws.includes(law)) laws.push(law)
          } else {
            const id = d.kind === 'service' ? plain+'.'+op.id : name(op.id)
            add(id,'operation',['value '+id],{needs:d.kind === 'service' ? [plain] : [],owner:d.kind+' '+plain},op)
          }
        }
      } else if (d.kind === 'foreign') {
        for (const op of d.methods) add(name(op.id),'foreign',['value '+name(op.id)],
          {needs:op.needs.map(name),specifier:textValue(d.path)},op)
      } else if (d.kind === 'table') {
        const key = own(name(d.id).split('.').at(-1))
        add(key,'table',['table '+key])
      } else if (d.kind === 'view') {
        add(name(d.id),'view',['value '+name(d.id)],{table:own(d.table)})
        views.set(d.id,'value '+name(d.id))
      } else if (d.kind === 'migration') {
        const table = d.keys[0]
        const entry = add(table+' migration '+d.version,'migration',[],{table})
        if (!listAt(migrations,table).includes(entry)) listAt(migrations,table).push(entry)
      } else if (d.kind === 'transactionDecl') {
        add(own(d.transaction),'transaction',['transaction '+own(d.transaction)])
      } else if (d.kind === 'provider') {
        add(name(d.id),'provider',['value '+name(d.id)],{needs:d.needs.map(name)})
      } else if (d.kind === 'impl') {
        // Keep the qualifier of anything from elsewhere. Two modules may
        // each have a Ticket.
        const local = full=>full.startsWith(m.name+'.') ? full.slice(m.name.length+1) : full
        add(own(local(name(d.id))+'('+local(name(d.target))+')'),'implementation',
          ['impl '+name(d.id)+'/'+name(d.target)])
      } else if (d.kind === 'test' || d.kind === 'law') {
        add(own(textValue(d.title)),d.kind)
      } else if (d.kind === 'contract') {
        const service = name(d.id)
        add(service+'['+d.bindings.map(b=>name(b.provider)).join(', ')+']','contract',[],{service})
      }
    }
  }
  for (const entry of [...entries].sort((a,b)=>ranks.indexOf(a.kind)-ranks.indexOf(b.kind))) {
    const taken = nodes.get(entry.base)
    let id = entry.base
    if (taken && taken.kind !== entry.kind) id += ' ('+entry.kind+')'
    for (let n=2, stem=id; nodes.has(id); n++) id = stem+' #'+n
    entry.id = id
    const {decl,module} = entry
    nodes.set(id,{name:id,kind:entry.kind,file:module.m.file,line:decl.line,column:decl.column,needs:[],
      ...entry.info,parts:[entry.part]})
    for (const copy of entry.copies) ids.set(copy.decl,id)
    for (const key of entry.keys) index.set(key,id)
  }
  // Report a required service by the identity its declaration was given.
  for (const node of nodes.values()) node.needs = node.needs.map(service=>index.get('service '+service) ?? service)

  // One pair of declarations can be related in more than one way, and each
  // way is followed by its own rule.
  function edge(from,to,kind,conservative = false) {
    if (!nodes.has(from) || !nodes.has(to)) throw new Error('impact edge without a declaration: '+from+' to '+to)
    if (from === to) return
    if (!edges.has(from)) edges.set(from,new Map())
    const targets = edges.get(from)
    if (!targets.has(to)) targets.set(to,new Map())
    targets.get(to).set(kind,conservative && (targets.get(to).get(kind) ?? true))
  }
  // A name without a declaration here is built in, and cannot be changed.
  function link(key,to,kind,conservative) {
    const from = index.get(key)
    if (from) edge(from,to,kind,conservative)
    return !!from
  }

  function proofs(roots,to,name) {
    const visited = new Set(), work = [...roots]
    while (work.length) {
      const proof = work.pop()
      if (visited.has(proof)) continue
      visited.add(proof)
      // A `given` proof is chosen by a caller, which carries the edge.
      const [id,target] = proof.key?.split('/') ?? []
      if (target) link('impl '+name(id)+'/'+name(target),to,'dispatch')
      for (const child of proof.dependencies || []) work.push(child)
    }
  }
  // Writes make the table's contents depend on the writer. A test's own
  // writes stay in its simulated database.
  const writers = new Map()
  function storage(x,{name:to,kind}) {
    const {key,op} = x.storage, table = index.get('table '+key)
    if (op === 'read') {
      const view = index.get(views.get(x.callee.value.id))
      edge(view ?? table,to,'data',true)
    } else if (!claims.has(kind) && kind !== 'migration') {
      if (!writers.has(table)) writers.set(table,new Set())
      writers.get(table).add(to)
    }
    // A change to the table declaration itself reaches its writers.
    if (op !== 'read') edge(table,to,'declaration')
    for (const entry of op === 'migrate' ? migrations.get(key) || [] : []) edge(entry.id,to,'call')
  }
  // Built-in services have no declarations here. Their users are noted, and
  // joined to the providers of the service once every body has been read.
  const builtinUsers = new Map()
  const usesBuiltin = (service,to)=>{
    if (!builtinUsers.has(service)) builtinUsers.set(service,new Set())
    builtinUsers.get(service).add(to)
  }
  function references({module:{m,name}},to,value) {
    const node = nodes.get(to), visited = new Set(), typed = new Set()
    const work = [[value,false]]
    const type = (id,kind = 'type')=>link(kind+' '+id,to,'type')
    // The checked type of an expression names what the source may not: the
    // record a literal builds, or the error a handler receives.
    function inferred(root) {
      const parts = [root]
      while (parts.length) {
        const t = resolve(parts.pop())
        if (typed.has(t)) continue
        typed.add(t)
        type(name(t.name))
        parts.push(...t.args)
      }
    }
    while (work.length) {
      const [x,pattern] = work.pop()
      if (!x || typeof x !== 'object' || visited.has(x)) continue
      visited.add(x)
      if (x.kind === 'call' && x.storage) storage(x,node)
      if (x.kind === 'ref' && x.ref) {
        const id = x.ref, target = nodes.get(index.get('value '+id))
        if (target?.kind === 'foreign') link('value '+id,to,'foreign',true)
        else if (target) link('value '+id,to,target.kind === 'type' ? 'type' : 'call')
        else {
          const [service,operation,more] = id.replace(/^Prelude\./,'').split('.')
          if (operation && !more) usesBuiltin(service,to)
        }
      }
      if (x.inferred) inferred(x.inferred)
      if (x.kind === 'record' && x.base) link('value '+name(x.base),to,'call')
      if (x.kind === 'transaction') link('transaction '+m.name+'.'+x.transaction,to,'type')
      // A change to a table reaches the transactions that name it.
      if (x.kind === 'transactionDecl')
        for (const table of x.tables) link('table '+m.name+'.'+table,to,'declaration')
      // One shape serves patterns and types. Where it stands decides which.
      if (x.name && x.args) {
        if (pattern && /^[A-Z]/.test(x.name)) link('value '+name(x.name),to,'type')
        else type(name(x.name))
      }
      if (x.kind === 'call' && x.callee.id === 'snapshot' && x.args[0]?.kind === 'ref')
        type(name(x.args[0].id),'service')
      if (x.provider) link('value '+name(x.provider),to,'supply')
      if (x.service) type(name(x.service),'service')
      for (const id of x.needs || []) type(name(id),'service')
      for (const id of x.fails || []) type(name(id))
      for (const r of x.requirements || x.parents || []) type(name(r.id),'interface')
      if (x.proofs) proofs(x.proofs,to,name)
      for (const [key,child] of Object.entries(x))
        if (!['effects','inferred','proofs'].includes(key))
          work.push([child,pattern || key === 'pat' || key === 'failure' || key === 'params' && x.kind === 'eq'])
    }
  }

  for (const entry of entries) for (const copy of entry.copies) references(copy,entry.id,copy.part)
  // Equations belong to the signature that precedes them.
  for (const module of modules) for (const d of module.m.decls) if (d.kind === 'eq') {
    const id = index.get('value '+module.name(d.id))
    if (nodes.get(id).parts[0].checkIndex !== d.checkIndex) nodes.get(id).parts.push(d)
    references({module},id,d)
  }
  for (const entry of entries) {
    const {decl:d,id,module:{name}} = entry
    if (entry.info.owner) link(entry.info.owner,id,'type')
    if (entry.kind === 'view') edge(index.get('table '+entry.info.table),id,'data',true)
    if (entry.kind === 'migration') edge(id,index.get('table '+entry.info.table),'data',true)
    if (entry.kind === 'provider') {
      const service = name(d.service)
      // A caller of the operation does not say which provider will run.
      if (link('service '+service,id,'type')) for (const op of d.methods) {
        const operation = index.get('value '+service+'.'+op.id)
        if (!operation) continue
        edge(id,operation,'dispatch',true)
        // A changed signature reaches whoever implements it.
        edge(operation,id,'signature')
      } else {
        const builtin = service.replace(/^Prelude\./,'')
        const users = new Set(builtinUsers.get(builtin))
        for (const node of nodes.values())
          if (node.needs.some(need=>need.replace(/^Prelude\./,'') === builtin)) users.add(node.name)
        for (const user of users) edge(id,user,'dispatch',true)
      }
    }
    if (entry.kind === 'implementation') {
      link('interface '+name(d.id),id,'type')
      link('type '+name(d.target),id,'type')
      for (const method of d.methods) {
        const operation = index.get('value '+name(method.id))
        if (operation) edge(operation,id,'signature')
      }
      for (const law of operations.get(name(d.id)) || []) edge(id,law.id,'dispatch')
    }
    if (entry.kind === 'contract')
      for (const law of serviceLaws.get(entry.info.service) || []) edge(law.id,id,'law')
  }
  for (const {graph} of checked) {
    lawEvidence(graph,ids,link)
    inheritedEvidence(graph,operations,link)
  }
  indirectWrites(nodes,edges,writers,edge)
  return {nodes,edges}
}

// Whoever calls a writer may decide what it stores, however many calls lie
// between them. So each of them can change the table as well.
function indirectWrites(nodes,edges,writers,edge) {
  const calls = ['call','dispatch','foreign','supply']
  for (const [table,direct] of writers) {
    const found = new Set(direct)
    for (const from of found) {
      edge(from,table,'data',true)
      for (const [to,kinds] of edges.get(from) || []) {
        const kind = nodes.get(to).kind
        if (!claims.has(kind) && kind !== 'migration' && calls.some(call=>kinds.has(call))) found.add(to)
      }
    }
  }
}

// An interface law runs with more implementations than its own: those of the
// parent interfaces, and those the implementation is instantiated over.
// Its body names none of them, since a caller of the law chooses them.
function inheritedEvidence(graph,laws,link) {
  const name = key=>graph.origins.get(key) ?? key
  const parents = new Map(), implementations = new Map()
  for (const d of graph.items) {
    if (d.kind === 'interface') parents.set(name(d.id),(d.parents || []).map(p=>name(p.id)))
    if (d.kind !== 'impl') continue
    const id = name(d.id)
    if (!implementations.has(id)) implementations.set(id,[])
    implementations.get(id).push(d)
  }
  for (const [iface,own] of implementations) for (const d of own) {
    if (!laws.has(iface)) continue
    // A parent is needed for the same type. A requirement is needed for
    // whatever types the suite chooses, so any implementation may be it.
    const sameType = new Set(), anyType = new Set(), work = [[iface,false]]
    for (const [id,any] of work) {
      const seen = any ? anyType : sameType
      if (seen.has(id)) continue
      seen.add(id)
      for (const parent of parents.get(id) || []) work.push([parent,any])
      for (const impl of implementations.get(id) || [])
        if (any || name(impl.target) === name(d.target))
          for (const r of impl.requirements) work.push([name(r.id),true])
    }
    for (const id of new Set([...sameType,...anyType]))
      for (const impl of implementations.get(id) || [])
        if (anyType.has(id) || name(impl.target) === name(d.target))
          for (const law of laws.get(iface))
            if (impl !== d) link('impl '+id+'/'+name(impl.target),law.id,'dispatch',true)
  }
}

// An authored law also depends on the generators and comparisons that verify
// picks for its values. No expression in the law names them.
function lawEvidence(graph,ids,link) {
  const {items} = graph, name = key=>graph.origins.get(key) ?? key
  if (!items.some(d=>['impl','contract','law'].includes(d.kind))) return
  const copy = resolved(items), original = new Map()
  copy.forEach((d,i)=>{
    original.set(d,items[i])
    d.methods?.forEach((method,j)=>original.set(method,items[i].methods[j]))
  })
  checkLaws(copy,items,(law,id,head,conservative)=>{
    const to = ids.get(original.get(law))
    if (to) link('impl '+name(id)+'/'+name(head),to,'dispatch',conservative)
  })
}

// Breadth first in name order, so a path is the shortest and never varies.
// How a declaration was reached decides what it passes on. One reached by a
// changed signature does not change how its other operations behave, but a
// longer path by dependency may, so it is then followed again.
function walk({nodes,edges},roots,certain) {
  const paths = new Map(roots.map(name=>[name,[{name,edge:'changed'}]]))
  const queue = roots.map(name=>({name,bySignature:false,path:paths.get(name)}))
  const followed = new Set(roots)
  for (const {name,bySignature,path} of queue) {
    const targets = [...edges.get(name) || []].sort(([a],[b])=>a < b ? -1 : 1)
    for (const [to,kinds] of targets) {
      // Only the changed declaration itself passes on a signature, or, for a
      // table or transaction, its declaration. Sharing a table does not make
      // one writer depend on another.
      const usable = [...kinds].filter(([kind,conservative])=>
        (!['declaration','signature'].includes(kind) || roots.includes(name)) &&
        !(kind === 'dispatch' && bySignature && nodes.get(to).kind === 'operation') &&
        !(certain && conservative))
        .sort(([a,x],[b,y])=>x-y || (a < b ? -1 : 1))
      if (!usable.length) continue
      const next = {name:to,bySignature:usable.every(([kind])=>kind === 'signature'),
        path:[...path,{name:to,edge:usable[0][0]}]}
      if (!paths.has(to)) paths.set(to,next.path)
      if (followed.has(to) || next.bySignature && followed.has(to+' by signature')) continue
      followed.add(next.bySignature ? to+' by signature' : to)
      queue.push(next)
    }
  }
  return paths
}

// An item is conservative only when no path of certain edges reaches it.
export function affected(graph,roots) {
  const certain = walk(graph,roots,true), every = walk(graph,roots,false)
  const result = new Map()
  for (const [name,path] of every)
    result.set(name,{path:certain.get(name) || path,conservative:!certain.has(name)})
  for (const name of roots) result.delete(name)
  return result
}
