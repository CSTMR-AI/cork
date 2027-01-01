import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse, error } from './parser.mjs'
import { tokenize } from './source.mjs'

// Load once per physical file. Resolve imports relative to the importer, even
// when that importer was itself found via a search directory.
export const standardDirectory = fileURLToPath(new URL('../stdlib/',import.meta.url))
export function findImport(file,id,paths,hasSource = existsSync) {
  return [dirname(file || '.'),...paths,standardDirectory]
    .map(dir => resolve(dir,id.split('.')[0]+'.crk')).find(hasSource)
}

// Match listing's precedence before dependency resolution checks privacy.
export function exportsModule(entries = [],items,id) {
  return entries.some(e => e.id === id && !e.expose) &&
    !items.some(d => d.id === id && ['data','error','interface'].includes(d.kind))
}

// Linking runs before the type checker's diagnostic handler. Keep the
// innermost module and its exact draft even when several entries import it.
function inModule(file,text,fn) {
  try { return fn() }
  catch (e) {
    if (e instanceof SyntaxError && e.source===undefined) {
      e.file = file
      e.source = text
    }
    throw e
  }
}

export function load(source, {filename, paths = [], tree, graph, projectSeparator, hasSource, readSource = f => readFileSync(f,'utf8')} = {}, preludeNames = new Set()) {
  const files = new Map(), names = new Map(), order = []
  const physical = file => file && existsSync(file) ? realpathSync(file) : file
  const checkable = d => !['module','uses','import'].includes(d.kind)

  function readFile(file,text,expected) {
    const path = physical(file)
    if (files.has(path)) {
      const entry = files.get(path)
      if (expected && entry.root.name !== expected) throw new SyntaxError('expected module '+expected)
      return entry
    }
    const items = parse(text)
    const header = items[0]?.kind === 'module' ? items.shift() : null
    const name = header?.id || 'Main'
    if (expected && header?.id !== expected) throw new SyntaxError('expected module '+expected+' in '+file)
    if (header && file && basename(file) !== name+'.crk') error(header,'module name must match file stem '+basename(file,'.crk'))
    const entry = {root:null,modules:new Map(),records:[],body:items}
    files.set(path,entry)
    entry.root = makeRecord(entry,header,null,file,text)
    for (const m of entry.records) if (m.parent)
      for (const sibling of m.parent.children) if (sibling !== m && !m.scope.has('module:'+sibling.shortName))
        m.scope.set('module:'+sibling.shortName,{id:sibling.shortName,key:sibling.name,owner:sibling,d:sibling.header})
    return entry
  }
  function makeRecord(entry,header,parent,file,text) {
    const name = parent ? parent.name+'.'+header.id : header?.id || 'Main'
    if (name === 'Prelude' || names.has(name)) error(header || entry.body[0],'duplicate module '+name)
    const items = parent ? header.items : entry.body
    const visible = parent ? parent.visible && exportsModule(parent.header?.entries,parent.items,header.id) : true
    const m = {name,shortName:parent ? header.id : name,parent,visible,file,text,header,items,
      decls:items.filter(checkable),imports:new Map(),uses:new Set(),scope:new Map(),exports:new Map(),
      records:new Set(),children:[],qualifiers:new Set(),qualifiedOwners:new Set(),qualifierAt:new Map(),state:'new'}
    names.set(name,m)
    entry.modules.set(name,m)
    entry.records.push(m)
    if (parent) {
      parent.children.push(m)
      parent.scope.set('module:'+m.shortName,{id:m.shortName,key:m.name,owner:m,d:header})
    }
    for (const d of items) if (d.kind === 'module') makeRecord(entry,d,m,file,text)
    return m
  }
  function visit(record,stack) {
    if (record.state === 'visiting' || record.state === 'done') return record
    record.state = 'visiting'
    inModule(record.file,record.text,()=>resolveHeaders(record,stack))
    record.state = 'done'
    order.push(record)
    return record
  }
  function inside(record,ancestor) {
    for (let at = record; at; at = at.parent) if (at === ancestor) return true
    return false
  }
  function resolveDependency(record,d,id,stack) {
    const target = findImport(record.file,id,paths,hasSource)
    if (!target) error(d,'cannot find module '+id)
    const first = id.split('.')[0]
    const path = physical(target)
    let entry = files.get(path), fresh = !entry
    if (fresh) {
      const text = readSource(target)
      entry = inModule(target,text,() => readFile(target,text,first))
    } else if (entry.root.name !== first) {
      throw new SyntaxError('expected module '+first)
    }
    const dep = id.includes('.') ? entry.modules.get(id) : entry.root
    if (!dep) error(d,'cannot find module '+id)
    if (!dep.visible && !inside(record,dep.parent)) {
      const owner = dep.parent
      const exported = (owner?.header?.entries || []).map(e => e.id).join(', ')
      error(d,`cannot import private module ${dep.name} (owner ${owner?.name || 'Main'} exports (${exported}))`)
    }
    if (fresh) for (const child of entry.records) visit(child,[...stack,record.name])
    else visit(dep,[...stack,record.name])
    return dep
  }
  function addHeader(record,d,id,stack,kind) {
    const current = record.imports.get(id)
    if (kind === 'import' && current?.imported) error(d,'duplicate import '+id)
    let item = current
    if (!item) {
      item = {dep:resolveDependency(record,d,id,stack)}
      record.imports.set(id,item)
    }
    if (kind === 'import') {
      item.imported = true
      item.d = d
      item.entries = d.entries
    } else {
      item.uses = true
      item.usesNode ??= d
      if (!item.d) item.d = d
    }
  }
  function resolveHeaders(record,stack) {
    let index = 0
    while (record.items[index] && ['import','uses'].includes(record.items[index].kind)) {
      const d = record.items[index++]
      if (d.kind === 'import') addHeader(record,d,d.id,stack,'import')
      else for (const id of d.ids) {
        record.uses.add(id)
        addHeader(record,d,id,stack,'uses')
      }
    }
    for (const d of record.items.slice(index))
      if (['module','import','uses'].includes(d.kind)) {
        if (d.kind === 'module') continue
        error(d,'expected module header then imports before declarations')
      }
    if (record.uses.size) for (const [id,item] of record.imports) {
      if (item.imported && !record.uses.has(id))
        error(item.d,`undeclared dependency ${id} (uses: ${[...record.uses].join(', ')})`)
      if (item.imported && item.entries?.length)
        error(item.d,`declared dependency ${id} must be imported behind a qualifier (use import ${id} without a list)`)
    }
  }

  function rejectCycles(includeQualifiers = false) {
    const nodes = [...order]
    const outgoing = new Map(nodes.map(m => [m, []]))
    for (const m of nodes) {
      for (const {dep} of m.imports.values()) outgoing.get(m).push(dep)
      for (const child of m.children) outgoing.get(m).push(child)
      if (includeQualifiers) for (const dep of m.qualifiers) outgoing.get(m).push(dep)
    }
    const index = new Map(), low = new Map(), stack = [], onStack = new Set()
    const components = []
    let next = 0
    function strong(m) {
      index.set(m,next); low.set(m,next); next++
      stack.push(m); onStack.add(m)
      for (const dep of outgoing.get(m)) {
        if (!index.has(dep)) {
          strong(dep)
          low.set(m,Math.min(low.get(m),low.get(dep)))
        } else if (onStack.has(dep)) {
          low.set(m,Math.min(low.get(m),index.get(dep)))
        }
      }
      if (low.get(m) === index.get(m)) {
        const component = []
        let dep
        do { dep = stack.pop(); onStack.delete(dep); component.push(dep) } while (dep !== m)
        components.push(component)
      }
    }
    for (const m of nodes) if (!index.has(m)) strong(m)
    const byName = (a,b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0
    const cyclic = components.find(component => component.length > 1 ||
      component.length === 1 && outgoing.get(component[0]).includes(component[0]))
    if (!cyclic) return
    const start = [...cyclic].sort(byName)[0]
    const path = [], seen = new Set()
    function walk(m) {
      seen.add(m); path.push(m)
      for (const dep of [...outgoing.get(m)].sort(byName)) {
        if (dep === start) { path.push(dep); return true }
        if (!seen.has(dep) && walk(dep)) return true
      }
      path.pop(); return false
    }
    walk(start)
    const node = cycleNode(path) || start.header || start.items[0]
    inModule(start.file,start.text,() =>
      error(node || start, 'import cycle '+path.map(m => m.name).join(' -> ')))
  }
  function cycleNode(path) {
    for (let i = 0; i < path.length-1; i++) {
      const from = path[i], to = path[i+1]
      if (from.qualifiers.has(to)) return from.qualifierAt.get(to)
      for (const {d,dep} of from.imports.values()) if (dep === to && d) return d
      if (to.parent === from) return to.header
    }
  }
  const initial = inModule(filename,source,() => readFile(filename,source,null))
  for (const record of initial.records) visit(record,[])
  rejectCycles(false)
  const root = initial.root
  // Keep source spelling separate from linker keys. A user name can never
  // spell a generated key, even when it contains double underscores.
  const linked = !!projectSeparator || order.length > 1 || /\bPrelude\./.test(source) ||
    root.decls.some(d => (d.kind === 'provider' || /^[A-Z]/.test(d.id) && d.kind !== 'impl') && preludeNames.has(d.id) ||
      // Foreign signatures are module values, including names like Json.decode.
      d.kind === 'foreign' && d.methods.some(op=>preludeNames.has(op.id)) ||
      d.constructors?.some(c => preludeNames.has(c.id)))
  const spelling = new WeakMap()
  const entry = [...(root.header ? [root.header] : []),...root.items]
  function remember(x) {
    if (!x || typeof x !== 'object' || spelling.has(x)) return
    const fields = {}
    spelling.set(x,fields)
    for (const [k,v] of Object.entries(x)) {
      if (['name','id','service','provider','base','target','needs','fails'].includes(k)) fields[k] = v
      remember(v)
    }
    if (x.name === 'Errors') fields.args = x.args
  }
  if (tree && !graph && linked) remember(entry)
  // Project builds choose one unspellable separator for the entire snapshot.
  let sep = projectSeparator || '__'
  while (!projectSeparator && order.some(m => m.text.includes(sep))) sep += '_'
  const origins = new Map(), context = new WeakMap()
  for (const m of order) inModule(m.file,m.text,()=>declare(m))
  function recordQualifier(m,dep,pos) {
    if (dep === m) return
    m.qualifiers.add(dep)
    if (!m.qualifierAt.has(dep)) m.qualifierAt.set(dep,pos)
  }
  function declare(m) {
    if (m.header) context.set(m.header,m)
    for (const {dep} of m.imports.values()) {
      const key = 'module:'+dep.name
      if (!m.scope.has(key)) m.scope.set(key,{id:dep.name,key:dep.name,owner:dep,d:dep.header})
    }
    m.key = id => linked ? id+sep+m.name.replaceAll('.',sep) : id
    function add(space,id,d,parent) {
      const key = space+':'+id
      if (m.scope.has(key)) error(d,'duplicate declaration '+id)
      const entry = {id,key:m.key(id),owner:m,d,parent}
      m.scope.set(key,entry)
      origins.set(entry.key,m.name+'.'+id)
    }
    for (const d of m.decls) {
      if (['data','error'].includes(d.kind)) add('type',d.id,d)
      if (d.kind === 'data') {
        m.records.add(m.key(d.id))
        for (const c of d.constructors) add('value',c.id,c,d)
      }
      if (['sig','provider','error'].includes(d.kind)) add('value',d.id,d)
      if (['interface','service'].includes(d.kind)) add(d.kind,d.id,d)
      if (['interface','foreign'].includes(d.kind))
        for (const op of d.methods) if (op.kind === 'sig') add('value',op.id,op,d)
    }
    function listing(pos,entries,from,to) {
      for (const {id,expose} of entries || []) {
        const moduleEntry = from.get('module:'+id)
        const type = from.get('type:'+id)
        let found = false
        // A flat declaration takes precedence over a same-named qualifier.
        if (moduleEntry && !type && !from.has('interface:'+id)) {
          if (expose) error(pos,'hidden or unavailable representation '+id)
          if (moduleEntry.owner && !moduleEntry.owner.visible && moduleEntry.owner.parent !== m)
            error(pos,'cannot re-export private module '+moduleEntry.owner.name)
          if (to.has('module:'+id)) error(pos,'name collision '+moduleEntry.id)
          to.set('module:'+id,{...moduleEntry,exposed:true})
          found = true
          // A sibling re-export must install its target even when no
          // declaration in this module refers to it directly.
          if (to === m.exports && m.parent && moduleEntry.owner.parent === m.parent)
            recordQualifier(m,moduleEntry.owner,pos)
        }
        if (expose && (type?.d.kind !== 'data' || type.d.opaque || from !== m.scope && !type.exposed))
          error(pos,'hidden or unavailable representation '+id)
        for (const [key,item] of from) {
          if (key.startsWith('module:')) continue
          const member = item.parent
          if (member) {
            if (member.id !== id) continue
            if (member.kind !== 'interface' && !(expose && member.kind === 'data')) continue
          } else if (item.id !== id) continue
          if (to.has(key)) error(pos,'name collision '+item.id)
          to.set(key,{...item,exposed:expose})
          found = true
        }
        if (!found) error(pos,'unknown or private name '+id)
      }
    }
    if (m.header) listing(m.header,m.header.entries,m.scope,m.exports)
    for (const {d,dep,imported,entries} of m.imports.values())
      if (imported) listing(d,entries,dep.exports,m.scope)
    const modules = [...m.scope.keys()].filter(key => key.startsWith('module:')).map(key => key.slice(7))
    for (const id of [m.name,'Prelude',...m.imports.keys(),...modules])
      if (m.scope.has('service:'+id)) error(m.header || m.items[0],'module and service collide '+id)
  }
  for (const m of order) inModule(m.file,m.text,()=>recordVisibility(m))
  function recordVisibility(m) {
    for (const {dep} of m.imports.values())
      for (const item of dep.exports.values()) if (item.exposed) m.records.add(item.key)
    const exposed = new Set()
    function exposeRecords(module) {
      if (!module || exposed.has(module)) return
      exposed.add(module)
      for (const item of module.exports.values()) {
        if (!item.exposed) continue
        if (item.d?.kind === 'data') m.records.add(item.key)
        else if (item.d?.kind === 'module' && item.owner) exposeRecords(item.owner)
      }
    }
    for (const [key,item] of m.scope) {
      if (key.startsWith('module:') && item.owner && item.owner !== m) exposeRecords(item.owner)
    }
  }

  for (const m of order) inModule(m.file,m.text,()=>link(m))
  function link(m) {
    function modulePrefix(id) {
      const parts = id.split('.')
      for (let cut = parts.length-1; cut >= 1; cut--) {
        const prefix = parts.slice(0,cut).join('.')
        const entry = m.scope.get('module:'+prefix)
        if (entry) return {entry,prefix,rest:parts.slice(cut)}
      }
      return null
    }
    function resolveModule(ref,space) {
      let module = ref.entry.owner
      for (let i = 0; i < ref.rest.length-1; i++) {
        const child = module.exports.get('module:'+ref.rest[i])
        if (!child) return {missing:'child',module,index:i,prefix:ref.prefix+'.'+ref.rest.slice(0,i+1).join('.')}
        module = child.owner
      }
      const name = ref.rest.at(-1), key = space+':'+name
      const entry = module.exports.get(key)
      // A selective qualifier can lead through a re-export to a different
      // owner. Keep that owner separate from the direct edges used by builds.
      if (entry && entry.owner !== m) m.qualifiedOwners.add(entry.owner)
      return {entry,module,key,name}
    }
    function missing(space,id,pos,dep,key,prefix,name) {
      const message = 'unknown or private '+space+' '+id
      if (space==='value' && dep && pos.kind==='ref' && pos.text===prefix) {
        // Preserve the qualifier and any intervening trivia. A real private
        // declaration is an access problem, never a spelling correction.
        const [dot,member] = tokenize(m.text).slice(pos.index+1).filter(t=>t.kind==='token')
        if (dot?.text==='.' && member?.text===name) {
          const names = [...dep.exports].filter(([k])=>k.startsWith('value:')).map(([,item])=>item.id)
          error(member,message,dep.scope.has(key) ? undefined : {actual:name,names})
        }
      }
      error(pos,message)
    }
    function find(space,id,pos) {
      const parts = id.split('.')
      if (parts.length === 1) return m.scope.get(space+':'+id)
      if (parts[0] === 'Prelude') return
      const ref = modulePrefix(id)
      if (ref) {
        const resolved = resolveModule(ref,space)
        if (resolved.entry) {
          recordQualifier(m,ref.entry.owner,pos)
          return resolved.entry
        }
        if (resolved.missing === 'child') error(pos,'unknown or private module '+resolved.prefix)
        return missing(space,id,pos,resolved.module,resolved.key,ref.prefix,resolved.name)
      }
      const [prefix,name] = parts
      const dep = m.imports.get(prefix)?.dep
      const key = space+':'+name
      const entry = dep?.exports.get(key)
      if (!entry) missing(space,id,pos,dep,key,prefix,name)
      return entry
    }
    function use(space,id,pos,pub = false) {
      const item = find(space,id,pos)
      if (pub && item?.owner) {
        const local = item.owner === m && !m.exports.has(space+':'+item.id)
        const privateNested = m.visible && item.owner !== m && !item.owner.visible
        if (local || privateNested) error(pos,'public signature mentions private '+space+' '+id)
      }
      return item?.key || id.replace(/^Prelude\./,'')
    }
    function value(id,pos) {
      const ref = modulePrefix(id)
      let servicePath = false
      if (ref) {
        const resolved = resolveModule(ref,'value')
        if (resolved.entry) {
          recordQualifier(m,ref.entry.owner,pos)
          return resolved.entry.key
        }
        if (resolved.missing === 'child') servicePath = true
        else return use('value',id,pos)
      }
      const parts = id.split('.')
      if (servicePath || parts.length === 2 && !m.imports.has(parts[0]) && parts[0] !== 'Prelude') {
        const method = parts.pop()
        return use('service',parts.join('.'),pos)+'.'+method
      }
      return use('value',id,pos)
    }
    const visited = new WeakSet()
    function walk(x,pub = false,pattern = false) {
      if (!x || typeof x !== 'object' || visited.has(x)) return
      visited.add(x)
      context.set(x,m)
      if (x.name && x.args && /^[A-Z]/.test(x.name) && x.text !== '(')
        x.name = pattern ? value(x.name,x) : use('type',x.name,x,pub)
      if (x.kind === 'ref') {
        if (x.id.startsWith('Prelude.')) x.prelude = true
        if (x.id.includes('.') || /^[A-Z]/.test(x.id)) x.id = value(x.id,x)
        else if (m.scope.has('value:'+x.id)) x.id = use('value',x.id,x)
      }
      if (x.kind === 'record' && x.base) x.base = use('value',x.base,x)
      if (x.kind === 'call' && x.callee.id === 'snapshot' && x.args[0]?.kind === 'ref') {
        const arg = x.args[0]
        arg.id = use('service',arg.id,arg)
        visited.add(arg)
      }
      if (x.service) x.service = use('service',x.service,x,pub)
      if (x.provider) x.provider = use('value',x.provider,x)
      if (x.needs) x.needs = x.needs.map(id => use('service',id,x,pub))
      if (x.fails) x.fails = x.fails.map(id => use('type',id,x,pub))
      for (const r of x.requirements || x.parents || []) r.id = use('interface',r.id,r,pub)
      for (const [key,v] of Object.entries(x)) {
        const pat = pattern || key === 'pat' || key === 'failure' || key === 'params' && x.kind === 'eq'
        walk(v,pub && key !== 'body' && key !== 'filter' && key !== 'state',pat)
      }
    }
    for (const d of m.decls) {
      const id = d.id
      const pub = [...m.exports.values()].some(e => e.d === d && (d.kind !== 'data' || e.exposed))
      if (d.kind === 'impl') {
        const iface = find('interface',id,d)
        const target = find('type',d.target,d)
        if (iface?.owner !== m && target?.owner !== m && linked) error(d,'implementation must own interface or outer constructor')
        d.id = use('interface',id,d)
        if (iface) for (const method of d.methods) method.id = iface.owner.key(method.id)
      } else if (d.kind === 'contract') d.id = use('service',id,d)
      else if (id) d.id = m.key(id)
      if (d.kind === 'interface' || d.kind === 'foreign')
        for (const op of d.methods) if (op.kind === 'sig') op.id = m.key(op.id)
      for (const c of d.constructors || []) c.id = m.key(c.id)
      walk(d,pub)
      if (d.kind === 'impl') d.target = d.head.name
    }
  }
  rejectCycles(true)
  for (const m of order) m.decls.forEach((item,index) => { item.checkIndex = m.name+':'+index })
  const display = text => linked ? text.replace(/[A-Za-z]\w*/g,id => origins.get(id) || id) : text
  const items = [...(root.header ? [root.header] : []),...order.flatMap(m => m.decls)]
  return {root,order,context,origins,linked,display,spelling,entry,
    items}
}
