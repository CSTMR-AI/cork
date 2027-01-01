import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { relative, sep } from 'node:path'
import { exportsModule } from '../checker/modules.mjs'
import { parse } from '../checker/parser.mjs'
import { project } from './project.mjs'

const catchAllNames = new Set(['Common','Shared','Core','Utils'])
const compare = (a,b) => a < b ? -1 : a > b ? 1 : 0
const gitPath = path => path.split(sep).join('/')

function git(root,args) {
  return spawnSync('git',['-C',root,...args],{encoding:'utf8'})
}

function gitTop(root) {
  const result = git(root,['rev-parse','--show-toplevel'])
  if (result.status !== 0) throw new Error((result.stderr || result.stdout).trim() || 'cannot find git top level from '+root)
  return result.stdout.trim()
}

function unique(values) {
  return [...new Set(values)].sort(compare)
}

// Parse-only architecture snapshot. No typecheck and no adapter loading.
export function extract(files = {}) {
  const modules = []
  const headers = new Map()
  const short = name => name.split('.').at(-1)
  function add(parent, header, items, file) {
    const name = parent ? parent.name + '.' + header.id : header?.id || 'Main'
    const record = {
      name,
      shortName: short(name),
      file,
      visible: parent ? parent.visible && exportsModule(headers.get(parent),parent.items,header.id) : true,
      parent: parent?.name || null,
      exports: header?.entries?.map(entry => entry.id) || [],
      exposed: header?.entries?.filter(entry => entry.expose).map(entry => entry.id) || [],
      dependencies: [],
      items: items || [],
    }
    headers.set(record,header?.entries)
    modules.push(record)
    for (const decl of items || []) {
      if (decl.kind === 'module') add(record,decl,decl.items,file)
      else if (decl.kind === 'import') record.dependencies.push(decl.id)
      else if (decl.kind === 'uses') record.dependencies.push(...(decl.ids || []))
    }
    record.dependencies = unique(record.dependencies)
    record.exports = unique(record.exports)
    record.exposed = unique(record.exposed)
    return record
  }
  for (const [file,text] of Object.entries(files)) {
    if (text == null) continue
    const items = parse(text)
    const header = items[0]?.kind === 'module' ? items[0] : null
    add(null,header,header ? items.slice(1) : items,file)
  }
  const byName = new Map(modules.map(m => [m.name,m]))
  const children = new Map(modules.map(m => [m.name,[]]))
  for (const m of modules) if (m.parent) children.get(m.parent).push(m)
  const aliases = new Map(modules.map(m => [m, new Map()]))
  for (const m of modules) {
    const map = aliases.get(m)
    for (const sibling of children.get(m.parent) || []) if (sibling !== m) map.set(sibling.shortName, sibling.name)
    for (const child of children.get(m.name)) map.set(child.shortName, child.name)
    for (const dep of m.dependencies) map.set(dep, dep)
  }
  // Resolve public qualifiers before selective imports, independent of file order.
  const exported = new Map()
  for (const m of modules) {
    const targets = new Map()
    for (const id of m.exports) {
      const target = aliases.get(m).get(id)
      if (target && exportsModule(headers.get(m),m.items,id)) targets.set(id,target)
    }
    exported.set(m.name,targets)
  }
  // Resolve selective imports in the exporter's scope, including siblings
  // it re-exports. Only a use of the short qualifier adds a dependency.
  for (const m of modules) {
    for (const decl of m.items) {
      if (decl.kind !== 'import' || !decl.entries) continue
      for (const {id} of decl.entries) {
        const target = exported.get(decl.id)?.get(id)
        if (target) aliases.get(m).set(id,target)
      }
    }
  }
  function resolvePrefix(m,prefix) {
    const parts = prefix.split('.')
    // An import can itself be dotted. Resolve the longest in-scope prefix
    // before looking up any further children of that module.
    for (let cut = parts.length; cut >= 1; cut--) {
      let target = aliases.get(m).get(parts.slice(0,cut).join('.'))
      if (!target) continue
      for (const part of parts.slice(cut)) target = exported.get(target)?.get(part)
      return byName.get(target)?.name
    }
    if (parts.length === 1 && byName.has(prefix)) return prefix
  }
  function qualifier(m,id) {
    const parts = id.split('.')
    for (let cut = parts.length-1; cut >= 1; cut--) {
      const prefix = parts.slice(0,cut).join('.')
      const resolved = resolvePrefix(m,prefix)
      if (resolved) return resolved
    }
  }
  function refs(node,out) {
    if (!node || typeof node !== 'object' || node.kind === 'module' || node.kind === 'import') return
    // The parser stores types and patterns in name, references and
    // constraints in id, and effect clauses as lists of qualified names.
    for (const id of [node.id,node.name,node.service,node.provider,...(node.needs || []),...(node.fails || [])])
      if (id?.includes('.') && /^[A-Z]/.test(id)) out.add(id)
    for (const value of Object.values(node)) refs(value,out)
  }
  for (const m of modules) {
    const qualified = new Set()
    refs(m.items,qualified)
    for (const id of qualified) {
      const owner = qualifier(m,id)
      if (owner && owner !== m.name) m.dependencies.push(owner)
    }
    m.dependencies = unique(m.dependencies)
  }
  modules.sort((a,b) => compare(a.name,b.name))
  return {modules}
}

function section(modules) {
  const added = [], removed = [], changed = []
  for (const module of modules) {
    if (module.kind === 'added') added.push(module.name)
    else if (module.kind === 'removed') removed.push(module.name)
    else if (module.kind === 'changed') changed.push(module.name)
  }
  return {added,removed,changed}
}

export function diff(baseModules,currentModules) {
  const base = new Map(baseModules.map(m=>[m.name,m]))
  const current = new Map(currentModules.map(m=>[m.name,m]))
  const modules = []
  const exports = {added:[],removed:[]}
  const dependencies = {added:[],removed:[]}
  const exposed = {added:[],removed:[]}
  for (const [name,module] of current) if (!base.has(name)) {
    modules.push({...module,kind:'added'})
    for (const id of module.exports) exports.added.push(name+'.'+id)
    for (const id of module.exposed || []) exposed.added.push(name+'.'+id+'(..)')
    for (const dep of module.dependencies) dependencies.added.push(name+' -> '+dep)
  }
  for (const [name,module] of base) if (!current.has(name)) {
    modules.push({...module,kind:'removed'})
    for (const id of module.exports) exports.removed.push(name+'.'+id)
    for (const id of module.exposed || []) exposed.removed.push(name+'.'+id+'(..)')
    for (const dep of module.dependencies) dependencies.removed.push(name+' -> '+dep)
  }
  for (const [name,module] of current) {
    const before = base.get(name)
    if (!before) continue
    const moduleExports = {added:[],removed:[]}
    const moduleDependencies = {added:[],removed:[]}
    const moduleExposed = {added:[],removed:[]}
    const beforeExports = new Set(before.exports)
    const afterExports = new Set(module.exports)
    for (const id of module.exports) if (!beforeExports.has(id)) moduleExports.added.push(name+'.'+id)
    for (const id of before.exports) if (!afterExports.has(id)) moduleExports.removed.push(name+'.'+id)
    const beforeDependencies = new Set(before.dependencies)
    const afterDependencies = new Set(module.dependencies)
    for (const dep of module.dependencies) if (!beforeDependencies.has(dep)) moduleDependencies.added.push(name+' -> '+dep)
    for (const dep of before.dependencies) if (!afterDependencies.has(dep)) moduleDependencies.removed.push(name+' -> '+dep)
    const beforeExposed = new Set(before.exposed || [])
    const afterExposed = new Set(module.exposed || [])
    for (const id of module.exposed || []) if (!beforeExposed.has(id)) moduleExposed.added.push(name+'.'+id+'(..)')
    for (const id of before.exposed || []) if (!afterExposed.has(id)) moduleExposed.removed.push(name+'.'+id+'(..)')
    exports.added.push(...moduleExports.added)
    exports.removed.push(...moduleExports.removed)
    dependencies.added.push(...moduleDependencies.added)
    dependencies.removed.push(...moduleDependencies.removed)
    exposed.added.push(...moduleExposed.added)
    exposed.removed.push(...moduleExposed.removed)
    if (moduleExports.added.length + moduleExports.removed.length +
        moduleDependencies.added.length + moduleDependencies.removed.length +
        moduleExposed.added.length + moduleExposed.removed.length > 0)
      modules.push({...module,kind:'changed'})
  }
  const moduleSection = section(modules)
  exports.added = unique(exports.added)
  exports.removed = unique(exports.removed)
  dependencies.added = unique(dependencies.added)
  dependencies.removed = unique(dependencies.removed)
  exposed.added = unique(exposed.added)
  exposed.removed = unique(exposed.removed)
  return {modules:moduleSection,exports,dependencies,exposed}
}

export function fanIn(modules) {
  const importers = new Map()
  for (const module of modules) {
    for (const dependency of module.dependencies || []) {
      if (!importers.has(dependency)) importers.set(dependency,new Set())
      importers.get(dependency).add(module.name)
    }
  }
  return importers
}

export function fanInWarnings(modules) {
  const warnings = []
  for (const [name,importers] of fanIn(modules)) {
    const shortName = name.split('.').at(-1)
    if (importers.size >= 8 || catchAllNames.has(shortName) && importers.size >= 5) {
      warnings.push(`warning: high fan-in module ${name} (${importers.size} importer${importers.size === 1 ? '' : 's'})`)
    }
  }
  return warnings.sort(compare)
}

function currentSnapshot(config) {
  const files = {}
  for (const file of config.files) files[gitPath(relative(config.root,file))] = readFileSync(file,'utf8')
  return extract(files).modules
}

function baseSnapshot(config,ref) {
  const top = gitTop(config.root)
  const source = gitPath(relative(top,config.source)) || '.'
  const args = ['ls-tree','-r','--name-only',ref,'--',source]
  const tree = git(top,args)
  if (tree.status !== 0) throw new Error((tree.stderr || tree.stdout).trim() || 'cannot read git ref '+ref)
  const files = {}
  for (const file of tree.stdout.trim().split('\n')) {
    if (!file.endsWith('.crk')) continue
    const shown = git(top,['show',ref+':'+file])
    if (shown.status !== 0) throw new Error((shown.stderr || shown.stdout).trim() || 'cannot read '+file+' at '+ref)
    files[file] = shown.stdout
  }
  return extract(files).modules
}

export function formatDiff(result) {
  const lines = [`Architecture diff --base ${result.base}`]
  const changed = result.dependencies.added.length || result.dependencies.removed.length ||
    result.exports.added.length || result.exports.removed.length ||
    result.exposed?.added.length || result.exposed?.removed.length ||
    result.modules.added.length || result.modules.removed.length || result.modules.changed.length
  if (!changed) {
    lines.push('No architecture changes.')
    return lines.join('\n')
  }
  lines.push('modules')
  for (const name of result.modules.added) lines.push('+ module '+name)
  for (const name of result.modules.removed) lines.push('- module '+name)
  for (const name of result.modules.changed) lines.push('~ module '+name)
  lines.push('exports')
  for (const name of result.exports.added) lines.push('+ export '+name)
  for (const name of result.exports.removed) lines.push('- export '+name)
  lines.push('representations')
  for (const name of result.exposed?.added || []) lines.push('+ representation '+name)
  for (const name of result.exposed?.removed || []) lines.push('- representation '+name)
  lines.push('dependencies')
  for (const name of result.dependencies.added) lines.push('+ dependency '+name)
  for (const name of result.dependencies.removed) lines.push('- dependency '+name)
  return lines.join('\n')
}

export function archCli(argv,output) {
  const json = output.json || argv.includes('--json')
  const args = argv.filter(argument => argument !== '--json')
  try {
    const [command,...rest] = args
    if (command !== 'diff') throw new Error('usage: cork arch diff --base REF [DIR]')
    let base, target
    while (rest.length) {
      const argument = rest.shift()
      if (argument === '--base') {
        if (!rest.length || rest[0].startsWith('--')) throw new Error('missing value for --base')
        base = rest.shift()
      } else if (argument.startsWith('-')) throw new Error('unexpected argument '+argument)
      else if (target === undefined) target = argument
      else throw new Error('expected one project directory')
    }
    if (!base) throw new Error('usage: cork arch diff --base REF [DIR]')
    const config = project(target)
    const result = {base,root:config.root,diff:diff(baseSnapshot(config,base),currentSnapshot(config))}
    if (json) output.log(JSON.stringify({...result,...result.diff},null,2))
    else output.log(formatDiff({base:result.base,...result.diff}))
    return 0
  } catch (error) {
    output.error((error.file ? error.file + ':' : '') + error.message,error)
    return error instanceof SyntaxError ? 1 : 2
  }
}
