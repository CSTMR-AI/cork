import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseTokens, error } from './parser.mjs'
import { preludeNames, randomNames, earlierPreludeNames, usesRandom } from './prelude.mjs'
import { declareTables, denyTable, linkTableFailures, linkTables } from './tables.mjs'
import { tokenize } from './source.mjs'

// Whether declarations need distinct linker keys. This stays out of load, whose
// frame is on the stack while it parses: more locals there lose nesting depth.
function linkage(root,source,needed) {
  const shadows = names => root.decls.some(d =>
    (d.kind === 'provider' || /^[A-Z]/.test(d.id) && d.kind !== 'impl') && names.has(d.id) ||
    // Foreign signatures are module values, including names like Json.decode.
    d.kind === 'foreign' && d.methods.some(op=>names.has(op.id)) ||
    d.constructors?.some(c => names.has(c.id)))
  const linkedAnyway = needed || /\bPrelude\./.test(source) || shadows(earlierPreludeNames)
  // A program that had one of Random's names first, and does not use Random, is
  // checked without it. Linking it would rename its public declarations.
  root.omitRandom = !linkedAnyway && shadows(randomNames) && !usesRandom(root,source)
  return linkedAnyway || !root.omitRandom && shadows(preludeNames)
}

// Only the bundled Json module's interface gets derived instances.
function markExternal(path,items) {
  if (path !== resolve(standardDirectory,'Json.crk')) return
  for (const d of items) if (d.kind === 'interface' && d.id === 'FromJson') d.externalJson = true
}

// Load once per physical file. Resolve imports relative to the importer, even
// when that importer was itself found via a search directory.
export const standardDirectory = fileURLToPath(new URL('../stdlib/',import.meta.url))
// The runtime implements this one library service itself, so that it can name
// the module that writes each entry. A program's own Logging module is ordinary.
const logging = resolve(standardDirectory,'Logging.crk')
// Marks the library's service and returns the linked name of its operation.
// It is separate from load, whose stack frame limits nesting depth.
function hostLogging(order) {
  const library = order.find(m => m.file && resolve(m.file) === logging)
  if (!library) return
  for (const d of library.decls) if (d.kind === 'service') d.hostLog = true
  return library.key('Log')+'.write'
}
export function findImport(file,id,paths,hasSource = existsSync) {
  return [dirname(file || '.'),...paths,standardDirectory]
    .map(dir => resolve(dir,id.split('.')[0]+'.crk')).find(hasSource)
}

// A local module can have the same name. Compare with the path an import tries.
const bundled = m => !!m.file && resolve(m.file) === resolve(standardDirectory,m.name+'.crk')

// Types and modules occupy the same slot. A lookup must still request the
// right kind of declaration (a module alone cannot be used as a type).
function slot(space,id) {
  return space === 'type' || space === 'module' ? id : space+':'+id
}

export function lookupBinding(table,space,id) {
  const item = table.get(slot(space,id))
  if (item?.space === space) return item
  if (space === 'module') return item?.qualifier
}

// Resolve without mutating the graph so searches can use the same paths as
// the linker. Keep both the direct qualifier and the owner after re-exports.
export function resolveName(scope,space,id) {
  const parts = id.split('.')
  if (parts.length === 1) return {entry:lookupBinding(scope,space,id)}
  const name = parts.at(-1)
  let cut = parts.length-1, prefix, qualifier
  for (; cut >= 1; cut--) {
    prefix = parts.slice(0,cut).join('.')
    qualifier = lookupBinding(scope,'module',prefix)?.owner
    if (qualifier) break
  }
  if (!qualifier) {
    if (parts[0] === 'Prelude') return {prelude:parts.slice(1).join('.')}
    if (space === 'value' && parts.length === 2) {
      const service = lookupBinding(scope,'service',parts[0])
      return {entry:{key:(service?.key || parts[0])+'.'+name}}
    }
    return {missing:{space,id}}
  }
  let dep = qualifier
  for (let i = cut; i < parts.length-1; i++) {
    const child = lookupBinding(dep.exports,'module',parts[i])
    if (!child) {
      const path = parts.slice(0,i+1).join('.')
      if (space !== 'value' || i !== parts.length-2) return {missing:{space:'module',id:path}}
      const service = lookupBinding(dep.exports,'service',parts[i])
      if (!service) return {missing:{space:'service',id:path}}
      return {entry:{key:service.key+'.'+name,owner:service.owner},qualifier}
    }
    dep = child.owner
  }
  const entry = lookupBinding(dep.exports,space,name)
  if (entry) return {entry,qualifier}
  return {missing:{space,id,dep,prefix,name}}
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

export function load(source, {filename, paths = [], tree, graph, projectSeparator, hasSource, scanSource, readSource = f => readFileSync(f,'utf8')} = {}) {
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
    const tokens = tokenize(text)
    const items = parseTokens(tokens)
    scanSource?.(path,file,tokens)
    const header = items[0]?.kind === 'module' ? items.shift() : null
    markExternal(path,items)
    const entry = {root:null,modules:new Map(),records:[],body:items}
    files.set(path,entry)
    entry.root = makeRecord(entry,header,null,file,text,expected)
    return entry
  }
  function makeRecord(entry,header,parent,file,text,expected) {
    const shortName = header?.id || 'Main'
    if (shortName === 'Prelude') error(header,'reserved module name Prelude')
    if (expected && header?.id !== expected) throw new SyntaxError('expected module '+expected+' in '+file)
    if (!parent && header && file && basename(file) !== shortName+'.crk') error(header,'module name must match file stem '+basename(file,'.crk'))
    const name = parent ? parent.name+'.'+shortName : shortName
    if (names.has(name)) error(header || entry.body[0],'duplicate module '+name)
    const items = parent ? header.items : entry.body
    const m = {name,shortName,parent,file,text,header,items,
      decls:items.filter(checkable),imports:new Map(),uses:new Set(),scope:new Map(),exports:new Map(),
      records:new Set(),reexports:[],children:[],qualifiers:new Set(),qualifiedOwners:new Set(),qualifierAt:new Map(),state:'new'}
    names.set(name,m)
    entry.modules.set(name,m)
    entry.records.push(m)
    if (parent) parent.children.push(m)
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
  const hasTables = order.some(m => m.decls.some(d => d.kind === 'table'))
  const hasBounds = order.some(m => m.header?.entries.some(e => e.needs))
  const linked = linkage(root,source,hasBounds || hasTables || !!projectSeparator || order.length > 1)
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
  // Bind every owner's exports before resolving imports. A dependency can
  // be visited before its parent, even when its whole file is already known.
  const bindImports = order.map(m => {
    const bind = inModule(m.file,m.text,()=>declare(m))
    return () => inModule(m.file,m.text,bind)
  })
  function recordQualifier(m,dep,pos) {
    if (dep === m) return
    m.qualifiers.add(dep)
    if (!m.qualifierAt.has(dep)) m.qualifierAt.set(dep,pos)
  }
  function declare(m) {
    if (m.header) context.set(m.header,m)
    function bind(table,item,pos,local = false) {
      const {id,space} = item
      const key = slot(space,id)
      const previous = table.get(key)
      if (previous) {
        const qualifier = lookupBinding(table,'module',id)
        if (space === 'module' && qualifier && qualifier.owner !== item.owner)
          error(pos,'ambiguous qualifier '+id)
        // A flat import only reserves its qualified path in the pinned
        // language. Keep that path local when a type occupies the slot.
        if (space === 'type' && previous.space === 'module' && previous.qualifiedOnly)
          item.qualifier = previous
        else if (local && previous.space === space) error(pos,'duplicate declaration '+id)
        else error(pos,'name collision '+id)
      }
      table.set(key,item)
    }
    function bindQualifier(id,owner,pos,qualifiedOnly = false) {
      bind(m.scope,{space:'module',id,key:owner.name,owner,d:owner.header,qualifiedOnly},pos)
    }
    // Children shadow siblings. Imports, uses and listed modules must
    // agree with that lexical scope before any member is looked up.
    for (const child of m.children) bindQualifier(child.shortName,child,child.header)
    for (const sibling of m.parent?.children || []) {
      if (sibling !== m && !lookupBinding(m.scope,'module',sibling.shortName))
        bindQualifier(sibling.shortName,sibling,sibling.header)
    }
    for (const {dep,d,uses} of m.imports.values()) bindQualifier(dep.name,dep,d,!uses && !dep.parent)
    m.key = id => linked ? id+sep+m.name.replaceAll('.',sep) : id
    function add(space,id,d,parent) {
      const entry = {space,id,key:m.key(id),owner:m,d,parent}
      bind(m.scope,entry,d,true)
      origins.set(entry.key,m.name+'.'+id)
    }
    for (const d of m.decls) {
      if (['data','error'].includes(d.kind)) add('type',d.id,d)
      if (d.kind === 'data') {
        m.records.add(m.key(d.id))
        for (const c of d.constructors) add('value',c.id,c,d)
      }
      if (['sig','provider','error','table','view'].includes(d.kind)) add('value',d.id,d)
      if (['interface','service'].includes(d.kind)) add(d.kind,d.id,d)
      if (['interface','foreign'].includes(d.kind))
        for (const op of d.methods) if (op.kind === 'sig') add('value',op.id,op,d)
    }
    declareTables(m)
    function listing(pos,entries,from,to,dependency) {
      for (const {id,expose} of entries || []) {
        const type = lookupBinding(from,'type',id)
        if (expose && (type?.d.kind !== 'data' || type.d.opaque || from !== m.scope && !type.exposed))
          error(pos,'hidden or unavailable representation '+id)
        let found = false
        for (const item of from.values()) {
          const member = item.parent
          if (member) {
            if (member.id !== id) continue
            if (member.kind !== 'interface' && !(expose && member.kind === 'data')) continue
          } else if (item.id !== id) continue
          const module = item.space === 'module'
          if (module && from.has('interface:'+id)) continue
          // Qualifier-only imports never travel with a type or re-export.
          const {qualifier,qualifiedOnly,...entry} = item
          bind(to,{...entry,exposed:module || expose},pos)
          found = true
          if (module && to === m.exports && m.parent && item.owner.parent === m.parent)
            recordQualifier(m,item.owner,pos)
        }
        if (!found) {
          const hidden = dependency && lookupBinding(dependency.scope,'value',id)
          if (hidden?.d.kind === 'table') denyTable(pos,hidden)
          error(pos,'unknown or private name '+id)
        }
      }
    }
    // A bounded value may be a listed import. Bind those exports after
    // their dependencies, keeping the original declaration as the target.
    if (m.header) listing(m.header,m.header.entries.filter(e=>!e.needs),m.scope,m.exports)
    return () => {
      for (const [id,{d,dep,entries,imported}] of m.imports) {
        checkImport(m,dep,d)
        for (const {id:name} of entries || []) {
          // An exported interface takes the spelling of a same-named child.
          if (lookupBinding(dep.exports,'interface',name)) continue
          const target = lookupBinding(dep.exports,'module',name)?.owner || names.get(dep.name+'.'+name)
          if (target) checkImport(m,target,d,{code:'PRIVATE_NAME',suggestion:'Check the defining module’s export list.'})
        }
        if (imported && m.uses.size) {
          if (!m.uses.has(id)) error(d,`undeclared dependency ${id} (uses: ${[...m.uses].join(', ')})`)
          if (entries?.length)
            error(d,`declared dependency ${id} must be imported behind a qualifier (use import ${id} without a list)`)
        }
        listing(d,entries,dep.exports,m.scope,dep)
      }
      for (const e of m.header?.entries || []) {
        if (!e.needs) continue
        context.set(e,m)
        const target = lookupBinding(m.scope,'value',e.id)
        if (target?.d.kind !== 'sig' || target.parent)
          error(e,'needs requires a function or value export: '+e.id)
        const item = {...target,exposed:false}
        bind(m.exports,item,e)
        if (target.owner !== m) m.reexports.push(item)
      }
      for (const item of m.scope.values()) {
        if (item.space === 'service' && (item.id === m.name || item.id === 'Prelude' || lookupBinding(m.scope,'module',item.id)))
          error(m.header || m.items[0],'module and service collide '+item.id)
      }
    }
  }

  function visible(m) {
    return m.visible ??= !m.parent || visible(m.parent) && lookupBinding(m.parent.exports,'module',m.shortName)?.owner === m
  }
  function checkImport(m,dep,pos,details) {
    if (dep.visible || inside(m,dep.parent)) return
    const owner = dep.parent
    const exported = (owner.header?.entries || []).map(e => e.id).join(', ')
    error(pos,`cannot import private module ${dep.name} (owner ${owner.name} exports (${exported}))`,details)
  }
  for (const m of order) visible(m)
  for (const bind of bindImports) bind()
  // Every table failure clause resolves here, before any module links. Do not
  // add a loop or function to load: that deepens the stack under the parser.
  for (const m of order) inModule(m.file,m.text,()=>{ recordVisibility(m); link(m,true) })
  function recordVisibility(m) {
    for (const item of m.exports.values()) {
      if (item.space === 'module' && !item.owner.visible && item.owner.parent !== m)
        error(m.header,'cannot re-export private module '+item.owner.name)
    }
    // Direct imports and re-exports use the same resolved module bindings.
    // A constructor can share a link key with a different type.
    const exposed = new Set()
    function exposeRecords(module) {
      if (!module || exposed.has(module)) return
      exposed.add(module)
      for (const item of module.exports.values()) {
        if (!item.exposed) continue
        if (item.space === 'type' && item.d.kind === 'data') m.records.add(item.key)
        else if (item.space === 'module') exposeRecords(item.owner)
      }
    }
    for (const item of m.scope.values()) {
      const module = item.space === 'module' ? item : item.qualifier
      if (module && module.owner !== m) exposeRecords(module.owner)
    }
  }

  // Resolve a signature once in its declaring scope, but check the resolved
  // bindings at every public boundary, including chains of re-exports.
  const publications = new Map(), bounds = new Map()
  for (const m of order) {
    const entries = new Map(m.header?.entries.map(e=>[e.id,e]))
    for (const item of m.exports.values()) {
      if (item.space === 'module' || item.d.kind === 'data' && !item.exposed) continue
      if (!publications.has(item.d)) publications.set(item.d,[])
      publications.get(item.d).push({module:m,entry:entries.get(item.id)})
    }
  }
  const logWrite = hostLogging(order)
  for (const m of order) inModule(m.file,m.text,()=>link(m))
  function link(m,failuresOnly) {
    function missing({space,id,dep,prefix,name},pos) {
      const hidden = dep && lookupBinding(dep.scope,space,name)
      if (hidden?.d.kind === 'table') denyTable(pos,hidden)
      const message = 'unknown or private '+space+' '+id
      if (space==='value' && dep && pos.kind==='ref' && pos.text===prefix) {
        // Preserve the qualifier and any intervening trivia. A real private
        // declaration is an access problem, never a spelling correction.
        const [dot,member] = tokenize(m.text).slice(pos.index+1).filter(t=>t.kind==='token')
        if (dot?.text==='.' && member?.text===name) {
          const names = [...dep.exports].filter(([k])=>k.startsWith('value:')).map(([,item])=>item.id)
          error(member,message,hidden ? undefined : {actual:name,names})
        }
      }
      error(pos,message)
    }
    function find(space,id,pos) {
      const result = resolveName(m.scope,space,id)
      if (result.missing) missing(result.missing,pos)
      if (result.prelude && pos.kind === 'ref') pos.prelude = true
      // Marked here because walk is recursive and its frame limits nesting.
      if (pos.kind === 'ref' && logWrite && result.entry?.key === logWrite) pos.logFrom = m.name
      if (result.qualifier) {
        recordQualifier(m,result.qualifier,pos)
        if (result.entry.owner !== m) m.qualifiedOwners.add(result.entry.owner)
      }
      return result
    }
    if (failuresOnly) return linkTableFailures(m,(id,pos) => find('type',id,pos).entry,bundled)
    function use(space,id,pos,pub = false) {
      const {entry:item,prelude} = find(space,id,pos)
      if (pub && item?.owner) for (const {module:exporter,entry} of pub) {
        const local = item.owner === exporter
        const privateNested = exporter.visible && !local && !item.owner.visible
        // A bound can name its own module's service without publishing the
        // methods. That exception does not travel with a re-export.
        const bounded = local && space === 'service' && entry?.needs
        if (!privateNested && (bounded || lookupBinding(item.owner.exports,space,item.id))) continue
        const prefix = exporter.name+'.'
        const full = item.owner.name+'.'+item.id
        const name = exporter === m ? id : full.startsWith(prefix) ? full.slice(prefix.length) : full
        inModule(exporter.file,exporter.text,()=>error(exporter === m ? pos : entry,
          'public signature mentions private '+space+' '+name))
      }
      return item?.key || prelude || id
    }
    for (const e of m.header?.entries || []) {
      if (!e.needs) continue
      const item = lookupBinding(m.exports,'value',e.id)
      item.capabilities = [...new Set(e.needs.map(id=>use('service',id,e,[{module:m,entry:e}])))]
      if (!bounds.has(item.d)) bounds.set(item.d,[])
      bounds.get(item.d).push({module:m,entry:e,granted:item.capabilities})
    }
    const findValue = (id,pos) => find('value',id,pos).entry
    const linkAccess = linkTables(m,findValue)
    const visited = new WeakSet()
    function walk(x,pub = false,pattern = false) {
      if (!x || typeof x !== 'object' || visited.has(x)) return
      visited.add(x)
      context.set(x,m)
      if (x.name && x.args && /^[A-Z]/.test(x.name) && x.text !== '(')
        x.name = pattern ? use('value',x.name,x) : use('type',x.name,x,pub)
      if (x.kind === 'transaction') linkAccess(x)
      if (hasTables && x.kind === 'call' && x.callee.kind === 'select' && x.callee.value.kind === 'ref') {
        const ref = x.callee.value
        linkAccess(x,findValue(ref.id,ref))
      }
      if (x.kind === 'ref') x.id = use('value',x.id,x)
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
        walk(v,['body','filter','state'].includes(key) ? false : pub,pat)
      }
    }
    for (const d of m.decls) {
      const id = d.id
      if (d.kind === 'impl') {
        const iface = find('interface',id,d).entry
        const target = find('type',d.target,d).entry
        if (iface?.owner !== m && target?.owner !== m && linked) error(d,'implementation must own interface or outer constructor')
        d.id = use('interface',id,d)
        if (iface) for (const method of d.methods) method.id = iface.owner.key(method.id)
      } else if (d.kind === 'contract') d.id = use('service',id,d)
      else if (id) d.id = m.key(id)
      if (d.kind === 'interface' || d.kind === 'foreign')
        for (const op of d.methods) if (op.kind === 'sig') op.id = m.key(op.id)
      for (const c of d.constructors || []) c.id = m.key(c.id)
      walk(d,publications.get(d))
      if (d.kind === 'impl') d.target = d.head.name
    }
  }
  rejectCycles(true)
  for (const m of order) m.decls.forEach((item,index) => { item.checkIndex = m.name+':'+index })
  const display = text => linked ? text.replace(/[A-Za-z]\w*/g,id => origins.get(id) || id) : text
  const items = [...(root.header ? [root.header] : []),...order.flatMap(m => m.decls)]
  return {root,order,context,origins,linked,display,spelling,entry,hasTables,bounds,
    items}
}
