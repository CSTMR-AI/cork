import { textValue } from '../checker/source.mjs'
import { checkLaws } from '../checker/law-check.mjs'
import { resolved } from '../checker/resolved.mjs'

const claims = new Set(['law','test','contract'])
// When two declarations share a name, the first kind here keeps it and the
// others add their kind, whatever order the source puts them in.
const ranks = ['function','constant','operation','foreign','provider','table','view','type',
  'implementation','interface','service','migration','transaction']

// Every syntax node kind the parser makes, with its fields that name another
// declaration. A test compares this list with the parser, so a new form cannot
// pass through impact unread.
export const syntax = {
  attempt:[], bind:[], binary:[], body:[], call:[], contract:['id','bindings'], data:[], ensure:[], eq:[], error:[],
  expect:[], fail:[], foreign:[], hole:[], if:[], impl:['id','target','requirements'], import:[], interface:['parents'],
  lambda:[], law:[], list:[], literal:[], match:[], migration:['table'], module:[], pair:[], provider:['service','needs'],
  record:['base'], ref:['ref','id'], retry:[], select:[], service:[], sig:['needs','fails','requirements'],
  table:['fails'], test:['bindings'], timeout:[], transaction:['transaction'], transactionDecl:['tables'], unary:[],
  uses:[], view:['from'], with:['bindings']
}

// Declarations and the edges between them, taken from checked sources.
// An edge runs from a dependency to the declaration that depends on it.
export function impactGraph(checked) {
  const nodes = new Map(), edges = new Map(), seen = new Set()
  const modules = []
  for (const {graph} of checked) for (const m of graph.order) {
    if (seen.has(m.name)) continue
    seen.add(m.name)
    modules.push({m,graph,name:key=>graph.origins.get(key) ?? key})
  }

  // Every declaration gets its identity here, before any edge exists. An
  // entry is found again by what refers to it, never by its report name.
  const entries = [], index = new Map(), ids = new Map(), constructors = new Map()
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
        const entry = {base,kind,keys,info,decl,part,module}
        entries.push(entry)
        return entry
      }
      if (d.kind === 'sig') {
        const kind = d.type.name === 'Fn' ? 'function' : 'constant'
        signatures.set(d.id,add(name(d.id),kind,['value '+name(d.id)],{needs:d.needs.map(name)}))
      } else if (d.kind === 'data' || d.kind === 'error') {
        add(name(d.id),'type',['type '+name(d.id)])
      } else if (d.kind === 'service' || d.kind === 'interface') {
        const plain = name(d.id)
        add(plain,d.kind,[d.kind+' '+plain],{},d,{...d,methods:d.methods.filter(op=>op.kind !== 'law')})
        for (const op of d.methods) {
          if (op.kind === 'law') {
            const law = add(plain+' '+textValue(op.title),'law',[],{},op)
            listAt(d.kind === 'interface' ? operations : serviceLaws,plain).push(law)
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
        listAt(migrations,table).push(add(table+' migration '+d.version,'migration',[],{table}))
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
  const order = entry=>claims.has(entry.kind) ? ranks.length : ranks.indexOf(entry.kind)
  // Titles are free text, so claims are named after everything else.
  for (const entry of [...entries].sort((a,b)=>order(a)-order(b))) {
    const taken = nodes.get(entry.base)
    let id = entry.base
    if (taken && taken.kind !== entry.kind && !(claims.has(taken.kind) && claims.has(entry.kind)))
      id += ' ('+entry.kind+')'
    for (let n=2, stem=id; nodes.has(id); n++) id = stem+' #'+n
    entry.id = id
    const {decl,module} = entry
    nodes.set(id,{name:id,kind:entry.kind,file:module.m.file,line:decl.line,column:decl.column,needs:[],
      ...entry.info,parts:[entry.part]})
    ids.set(decl,id)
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

  for (const {m,name} of modules) {
    for (const d of m.decls) if (d.kind === 'data' || d.kind === 'error')
      for (const c of d.constructors || []) constructors.set(name(c.id),ids.get(d))
  }
  for (const {m,name} of modules) for (const item of m.exports.values())
    if (item.d.kind === 'data' && item.owner === m)
      for (const c of item.d.constructors) constructors.set(c.id,index.get('type '+name(item.d.id)))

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
  function storage(x,{name:to,kind}) {
    const {key,op} = x.storage, table = index.get('table '+key)
    if (op === 'read') {
      const view = index.get(views.get(x.callee.value.id))
      edge(view ?? table,to,'data',true)
    } else if (!claims.has(kind) && kind !== 'migration') edge(to,table,'data',true)
    // A change to the table declaration itself reaches its writers.
    if (op !== 'read') edge(table,to,'declaration')
    for (const entry of op === 'migrate' ? migrations.get(key) || [] : []) edge(entry.id,to,'call')
  }
  function references(entry,value) {
    const {m,name} = entry.module, node = nodes.get(entry.id), to = entry.id, visited = new Set(), work = [value]
    const type = (id,kind = 'type')=>link(kind+' '+id,to,'type')
    while (work.length) {
      const x = work.pop()
      if (!x || typeof x !== 'object' || visited.has(x)) continue
      visited.add(x)
      if (x.kind === 'call' && x.storage) storage(x,node)
      if (x.kind === 'ref') {
        const id = x.ref, target = nodes.get(index.get('value '+id))
        if (target?.kind === 'foreign') link('value '+id,to,'foreign',true)
        else if (target) link('value '+id,to,'call')
        else if (constructors.has(id)) edge(constructors.get(id),to,'type')
      }
      if (x.kind === 'record' && x.base) link('value '+name(x.base),to,'call')
      if (x.kind === 'transaction') link('transaction '+m.name+'.'+x.transaction,to,'type')
      // A change to a table reaches the transactions that name it.
      if (x.kind === 'transactionDecl')
        for (const table of x.tables) link('table '+m.name+'.'+table,to,'declaration')
      if (x.name && x.args) {
        const built = constructors.get(x.name) ?? constructors.get(name(x.name))
        if (built) edge(built,to,'type')
        else type(name(x.name))
      }
      if (x.provider) link('value '+name(x.provider),to,'supply')
      if (x.service) type(name(x.service),'service')
      for (const id of x.needs || []) type(name(id),'service')
      for (const id of x.fails || []) type(name(id))
      for (const r of x.requirements || x.parents || []) type(name(r.id),'interface')
      if (x.proofs) proofs(x.proofs,to,name)
      for (const [key,child] of Object.entries(x))
        if (!['effects','inferred','proofs'].includes(key)) work.push(child)
    }
  }

  for (const entry of entries) references(entry,entry.part)
  // Equations belong to the signature that precedes them.
  for (const {m} of modules) for (const d of m.decls) if (d.kind === 'eq') {
    const entry = signatures.get(d.id)
    nodes.get(entry.id).parts.push(d)
    references(entry,d)
  }
  for (const entry of entries) {
    const {decl:d,id,module:{name}} = entry
    if (entry.info.owner) link(entry.info.owner,id,'type')
    if (entry.kind === 'view') edge(index.get('table '+entry.info.table),id,'data',true)
    if (entry.kind === 'migration') edge(id,index.get('table '+entry.info.table),'data',true)
    if (entry.kind === 'provider') {
      const service = name(d.service)
      link('service '+service,id,'type')
      // A caller of the operation does not say which provider will run. A
      // built-in operation has no declaration, and its users name the provider.
      for (const op of d.methods) {
        const operation = index.get('value '+service+'.'+op.id)
        if (operation) edge(id,operation,'dispatch',true)
      }
    }
    if (entry.kind === 'implementation') {
      link('interface '+name(d.id),id,'type')
      link('type '+name(d.target),id,'type')
      for (const law of operations.get(name(d.id)) || []) edge(id,law.id,'dispatch')
    }
    if (entry.kind === 'contract')
      for (const law of serviceLaws.get(entry.info.service) || []) edge(law.id,id,'law')
  }
  for (const {graph} of checked) lawEvidence(graph,ids,link)
  return {nodes,edges}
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
  checkLaws(copy,items,(law,interfaces,head)=>{
    const to = ids.get(original.get(law))
    if (to) for (const id of interfaces) link('impl '+name(id)+'/'+name(head),to,'dispatch')
  })
}

// Breadth first in name order, so a path is the shortest and never varies.
function walk(edges,roots,certain) {
  const paths = new Map(roots.map(name=>[name,[{name,edge:'changed'}]]))
  for (const name of paths.keys()) {
    const targets = [...edges.get(name) || []].sort(([a],[b])=>a < b ? -1 : 1)
    for (const [to,kinds] of targets) {
      // Sharing a table does not make one writer depend on another.
      const usable = [...kinds].filter(([kind,conservative])=>
        (kind !== 'declaration' || roots.includes(name)) && !(certain && conservative))
        .sort(([a,x],[b,y])=>x-y || (a < b ? -1 : 1))
      if (usable.length && !paths.has(to)) paths.set(to,[...paths.get(name),{name:to,edge:usable[0][0]}])
    }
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
