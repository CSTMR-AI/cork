import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { relative, resolve, sep } from 'node:path'
import { appendAll } from '../checker/arrays.mjs'
import { load, standardDirectory } from '../checker/modules.mjs'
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

function architecture(m,origins) {
  const exposed = [], bindings = new Map()
  const dependencies = [...m.imports.values()].map(({dep}) => dep.name)
  for (const dep of m.qualifiers) dependencies.push(dep.name)
  for (const dep of m.qualifiedOwners) dependencies.push(dep.name)
  // Linker keys can differ between snapshots. Compare resolved names and
  // signature structure without source positions or equation bodies.
  const name = id => origins.get(id) || id
  // A constant can itself have an arrow type. Its equation determines the kind.
  const constants = new Set()
  for (const owner of new Set([m,...m.reexports.map(item=>item.owner)]))
    for (const d of owner.decls) if (d.kind === 'eq' && d.params === null) constants.add(d.id)
  function type(t) {
    const id = /^[A-Z]/.test(t.name) ? name(t.name) : t.name
    return [id,t.args.map(type),t.params?.map(p => [p.label,!!p.block])]
  }
  const requirement = r => [name(r.id),type(r.type)]
  function signature(d) {
    if (d.kind === 'data') return [d.vars,d.opaque]
    if (d.kind === 'interface') return [d.variable,d.parents.map(requirement)]
    if (d.kind === 'sig') return [type(d.type),
      d.requirements.map(requirement),unique(d.needs.map(name)),unique(d.fails.map(name))]
    if (d.kind === 'provider') return [name(d.service),unique(d.needs.map(name))]
    if (d.kind === 'view') return [d.storage.key,d.storage.row,
      ...(d.storage.failures ? [unique(Object.values(d.storage.failures).map(name))] : [])]
    if (d.args) return d.args.map(type)
  }
  // Group members under the resolved declaration. Keep the type head
  // comparable even when one revision hides its fields or constructors.
  const declarations = new Map([...m.exports.values()].map(item => [item.d,item.id]))
  for (const item of m.exports.values()) {
    const id = declarations.get(item.parent) ?? item.id
    if (!bindings.has(id)) bindings.set(id,{signature:[],representation:[]})
    const binding = bindings.get(id)
    if (item.parent?.kind === 'data') {
      binding.representation.push(JSON.stringify(['constructor',item.id,signature(item.d)]))
      continue
    }
    const kind = item.d.kind === 'sig' ? (constants.has(item.d.id) ? 'const' : 'fn') : item.d.kind
    if (item.capabilities) binding.signature.push(JSON.stringify(['capabilities',unique(item.capabilities.map(name))]))
    binding.signature.push(JSON.stringify([item.space,kind,item.owner.name,item.id,signature(item.d)]))
    if (item.space === 'module') dependencies.push(item.owner.name)
    else if (!item.parent && item.exposed) {
      exposed.push(id)
      for (const field of item.d.fields || [])
        binding.representation.push(JSON.stringify(['field',field.id,type(field.value)]))
    }
    if (item.space === 'service')
      for (const method of item.d.methods) if (method.kind === 'sig')
        binding.signature.push(JSON.stringify(['method',method.id,signature(method)]))
  }
  const exports = unique(bindings.keys())
  const identities = Object.fromEntries(exports.map(id => [id,unique(bindings.get(id).signature).join('|')]))
  const representations = Object.fromEntries(exposed.map(id => [id,unique(bindings.get(id).representation).join('|')]))
  return {name:m.name,shortName:m.shortName,file:m.file,visible:m.visible,parent:m.parent?.name || null,
    exports,identities,representations,exposed:unique(exposed),dependencies:unique(dependencies)}
}

function diskSource(file) {
  if (existsSync(file)) return readFileSync(file,'utf8')
}

// Link each snapshot independently, without type checking or loading adapters.
export function extract(files = {}, paths = [], external = () => undefined) {
  const sources = new Map()
  for (const [file,text] of Object.entries(files)) if (text != null) sources.set(resolve(file),text)
  const modules = [], reached = new Set()
  const cache = new Map(sources)
  function readSource(file) {
    if (!cache.has(file)) {
      const text = file.startsWith(standardDirectory) ? diskSource(file) : external(file)
      cache.set(file,text)
    }
    return cache.get(file)
  }
  const hasSource = file => readSource(file) != null
  for (const [filename,text] of sources) {
    if (reached.has(filename)) continue
    const {order,origins} = load(text,{filename,paths,hasSource,readSource})
    for (const m of order) {
      if (!sources.has(m.file) || reached.has(m.file)) continue
      modules.push(architecture(m,origins))
    }
    for (const m of order) reached.add(m.file)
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
  const visibility = {public:[],private:[]}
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
    const visibilityChanged = before.visible !== module.visible
    if (visibilityChanged) visibility[module.visible ? 'public' : 'private'].push(name)
    const beforeDependencies = new Set(before.dependencies)
    const afterDependencies = new Set(module.dependencies)
    for (const dep of module.dependencies) if (!beforeDependencies.has(dep)) moduleDependencies.added.push(name+' -> '+dep)
    for (const dep of before.dependencies) if (!afterDependencies.has(dep)) moduleDependencies.removed.push(name+' -> '+dep)
    const beforeExposed = new Set(before.exposed || [])
    const afterExposed = new Set(module.exposed || [])
    // A switch between T and T(..) already has its own representation delta.
    const changed = module.exports.filter(id => beforeExports.has(id) && (
      before.identities?.[id] !== module.identities?.[id] ||
      beforeExposed.has(id) && afterExposed.has(id) && before.representations?.[id] !== module.representations?.[id]))
    for (const id of changed) (exports.changed ??= []).push(name+'.'+id)
    for (const id of module.exposed || []) if (!beforeExposed.has(id)) moduleExposed.added.push(name+'.'+id+'(..)')
    for (const id of before.exposed || []) if (!afterExposed.has(id)) moduleExposed.removed.push(name+'.'+id+'(..)')
    appendAll(exports.added,moduleExports.added)
    appendAll(exports.removed,moduleExports.removed)
    appendAll(dependencies.added,moduleDependencies.added)
    appendAll(dependencies.removed,moduleDependencies.removed)
    appendAll(exposed.added,moduleExposed.added)
    appendAll(exposed.removed,moduleExposed.removed)
    if (visibilityChanged || changed.length || moduleExports.added.length + moduleExports.removed.length +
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
  return {modules:moduleSection,visibility,exports,dependencies,exposed}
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

export function fanInWarnings(modules,display = name=>name) {
  const warnings = []
  for (const [name,importers] of fanIn(modules)) {
    const shortName = name.split('.').at(-1)
    if (importers.size >= 8 || catchAllNames.has(shortName) && importers.size >= 5) {
      warnings.push({ code: 'CATCHALL_WARNING', message: `warning: high fan-in module ${display(name)} (${importers.size} importer${importers.size === 1 ? '' : 's'})` })
    }
  }
  return warnings.sort(compare)
}

function currentSnapshot(config) {
  const files = {}
  for (const file of config.files) files[file] = readFileSync(file,'utf8')
  return extract(files,config.paths,diskSource).modules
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
    files[resolve(top,file)] = shown.stdout
  }
  return extract(files,config.paths,file => {
    const path = gitPath(relative(top,file))
    if (path.startsWith('../')) return diskSource(file)
    const shown = git(top,['show',ref+':'+path])
    if (shown.status === 0) return shown.stdout
  }).modules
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
  const visibility = new Map()
  for (const [access,names] of Object.entries(result.visibility || {}))
    for (const name of names) visibility.set(name,access)
  for (const name of result.modules.changed) {
    const access = visibility.get(name)
    lines.push('~ module '+name+(access ? ' (now '+access+')' : ''))
  }
  lines.push('exports')
  for (const name of result.exports.added) lines.push('+ export '+name)
  for (const name of result.exports.removed) lines.push('- export '+name)
  for (const name of result.exports.changed || []) lines.push('~ export '+name)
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
