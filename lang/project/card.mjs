import { signatureParts } from '../checker/catalog.mjs'
import { ty } from '../checker/print.mjs'
import { textValue } from '../checker/source.mjs'
import { fanInWarnings } from './arch.mjs'

const omitted = ['Private declarations and modules', 'Hidden type representations',
  'Bodies, provider state and adapter details', 'Verification results', 'Other comments']

// Linker visibility tracks nested exports. A root also needs a public header.
const publicModule = m=>m.header && m.visible
const dependencyName = m=>publicModule(m) ? m.name : '(private)'

function dependenciesOf(m) {
  const nested = m.children.filter(publicModule).map(c=>c.name)
  const dependencies = {imports:[],uses:[],nested}
  for (const {dep,imported,uses} of m.imports.values()) {
    if (imported) dependencies.imports.push(dependencyName(dep))
    if (uses) dependencies.uses.push(dependencyName(dep))
  }
  // As in arch, a qualifier and the owner reached through it may differ.
  // Keep references outside the declared lists distinct from actual imports.
  const listed = new Set([...m.imports.keys(),...nested])
  const implicit = new Set()
  for (const edges of [m.qualifiers,m.qualifiedOwners]) {
    for (const dep of edges) if (!listed.has(dep.name)) implicit.add(dependencyName(dep))
  }
  if (implicit.size) dependencies.implicit = [...implicit].sort()
  return dependencies
}

// Only adjacent, whole-line comments on public declarations are documentation.
// Never slice a declaration out of source: its body may contain private names.
function moduleCard(m,{display,origins},constants,services) {
  const lines = m.text.split(/\r?\n/)
  const commentary = [], contracts = [], exports = []
  const types = [], tables = [], views = []
  const required = new Set(), granted = new Set()
  const type = t=>display(ty(t))
  const failures = d=>d.storage.failures ? {fails:Object.values(d.storage.failures).map(display).sort()} : {}
  const short = id=>(origins.get(id) || id).split('.').at(-1)
  function comment(name,d) {
    const block = []
    for (let i=d.line-2;i>=0 && /^\s*#/.test(lines[i]);i--)
      block.push(lines[i].replace(/^\s*# ?/,''))
    if (block.length) commentary.push({name,text:block.reverse().join('\n')})
  }
  if (m.header) comment(m.name,m.header)
  // Constructors and operations travel with their public parent. Errors
  // occupy both the type and value namespaces, but have one declaration.
  const published = new Map()
  for (const item of m.exports.values()) if (!item.parent) published.set(item.d,item)
  for (const {id:name,d,owner,exposed,capabilities} of published.values()) {
    if (owner === m) comment(name,d)
    const entry = {name,kind:d.kind}
    switch (d.kind) {
      case 'module':
        entry.module = owner.name
        break
      case 'sig':
        entry.kind = constants.has(d.id) ? 'constant' : 'function'
        Object.assign(entry,signatureParts(d,display))
        if (capabilities) entry.bound = capabilities.map(display).sort()
        break
      case 'service':
      case 'interface':
        if (d.kind === 'interface') {
          entry.parameter = d.variable
          entry.parents = d.parents.map(r=>display(r.id)+'('+type(r.type)+')')
        }
        entry.methods = d.methods.filter(op=>op.kind === 'sig').map(op=>({
          name:short(op.id),...signatureParts(op,display,d)
        }))
        break
      case 'provider':
        entry.service = display(d.service)
        entry.needs = d.needs.map(display)
        break
      case 'data': {
        entry.kind = 'type'
        const shape = {name,visibility:exposed ? 'public' : 'opaque'}
        if (exposed) {
          shape.parameters = d.vars
          if (d.fields) shape.fields = d.fields.map(f=>({name:f.id,type:type(f.value)}))
          else shape.constructors = d.constructors.map(c=>({name:short(c.id),args:c.args.map(type)}))
        }
        types.push(shape)
        break
      }
      case 'error':
        types.push({name,visibility:'public',args:d.args.map(type)})
        break
      case 'view':
        views.push({name,table:d.table,row:d.storage.row,...failures(d)})
        entry.needs = ['Database']
        entry.methods = [{name:'read',type:'Int -> Maybe('+d.storage.row+')',needs:entry.needs,given:[],fails:failures(d).fails || []}]
        break
    }
    for (const signature of [entry,...(entry.methods || [])])
      for (const service of signature.needs || []) required.add(service)
    for (const service of entry.bound || []) granted.add(service)
    exports.push(entry)
  }

  function claim(d,owner) {
    contracts.push({kind:d.kind,name:d.title ? textValue(d.title) : display(d.id),
      owner,integration:!!d.integration,status:'not run'})
  }
  for (const d of m.decls) {
    if (d.kind === 'table') tables.push({name:short(d.id),row:d.storage.row,...failures(d)})
    if (d.kind === 'law' || d.kind === 'test') claim(d)
    if (d.kind === 'contract' && services.has(d.id)) claim(d)
    if (published.has(d) && ['service','interface'].includes(d.kind))
      for (const method of d.methods) if (method.kind === 'law') claim(method,display(d.id))
  }
  const facts = {interface:exports,data:{types,tables,views},dependencies:dependenciesOf(m),
    capabilities:{required:[...required].sort(),granted:[...granted].sort()}}
  return {module:m.name,facts,contracts,commentary,omitted}
}

export function moduleCards({project,revision,checked,moduleGraph},target) {
  const files = new Set(project.files), modules = new Map(), visible = new Set()
  for (const {graph} of checked) {
    const constants = new Set(graph.items.filter(d=>d.kind === 'eq' && d.params === null).map(d=>d.id))
    const services = new Set()
    for (const m of graph.order) if (publicModule(m))
      for (const item of m.exports.values()) if (item.space === 'service') services.add(item.key)
    for (const m of graph.order) {
      if (!publicModule(m)) continue
      visible.add(m.name)
      // List project sources by default. A caller can also request a
      // checked dependency from a search directory by its public name.
      if (modules.has(m.name) || !(files.has(m.file) || m.name === target)) continue
      modules.set(m.name,()=>moduleCard(m,graph,constants,services))
    }
  }
  if (target && !modules.has(target)) {
    const error = new SyntaxError('Unknown or private module '+target)
    error.details = {code:'MODULE_NOT_FOUND',suggestion:'Run cork card to list public modules. Check the parent export list for a nested module.'}
    throw error
  }
  const cards = (target ? [target] : [...modules.keys()].sort()).map(name=>modules.get(name)())
  const warnings = fanInWarnings(moduleGraph,name=>visible.has(name) ? name : '(private)')
  return {revision,cards,warnings}
}

const fails = d=>d.fails ? ' fails '+d.fails.join(', ') : ''

function signature(entry) {
  let text = entry.name+' : '+entry.type
  for (const key of ['given','needs','fails'])
    if (entry[key].length) text += ' '+key+' '+entry[key].join(', ')
  if (entry.bound) text += '  [grant ('+entry.bound.join(', ')+')]'
  return text
}

const list = names=>names.join(', ') || 'none'
const args = types=>types?.length ? '('+types.join(', ')+')' : ''
export function cardText({revision,cards}) {
  const lines = ['Revision '+revision]
  for (const {module,facts,contracts,commentary,omitted} of cards) {
    const {data,dependencies,capabilities} = facts
    lines.push('',module,'Checked facts','  Interface')
    for (const entry of facts.interface) {
      let text = entry.type ? signature(entry) : entry.name
      if (entry.module) text = entry.module
      if (entry.service) text += ' : '+entry.service+' needs '+list(entry.needs)
      if (entry.parameter) text += '('+entry.parameter+')'+(entry.parents.length ? ' given '+list(entry.parents) : '')
      lines.push('    '+entry.kind+' '+text)
      for (const method of entry.methods || []) lines.push('      '+signature(method))
    }
    if (!facts.interface.length) lines.push('    none')
    lines.push('  Data')
    if (!data.types.length && !data.tables.length && !data.views.length) lines.push('    none')
    for (const shape of data.types) {
      let text = shape.name+args(shape.parameters || shape.args)
      if (shape.fields) text += ' = { '+shape.fields.map(f=>f.name+': '+f.type).join(', ')+' }'
      if (shape.constructors) text += ' = '+shape.constructors.map(c=>c.name+args(c.args)).join(' | ')
      lines.push('    '+shape.visibility+' '+text)
    }
    for (const table of data.tables) lines.push('    owns table '+table.name+' : '+table.row+fails(table))
    for (const view of data.views) lines.push('    publishes view '+view.name+' from '+view.table+' : '+view.row+' needs Database'+fails(view))
    lines.push('  Dependencies')
    for (const [kind,names] of Object.entries(dependencies)) lines.push('    '+kind+' '+list(names))
    lines.push('  Capabilities','    required '+list(capabilities.required),'    granted '+list(capabilities.granted),
      'Contracts and laws')
    if (!contracts.length) lines.push('  none')
    for (const c of contracts) lines.push('  '+(c.integration ? 'integration ' : '')+c.kind+' '+
      (c.owner ? c.owner+' · ' : '')+JSON.stringify(c.name)+' — '+c.status)
    lines.push('Commentary (authored)')
    if (!commentary.length) lines.push('  none')
    for (const c of commentary) lines.push('  '+c.name+' — '+c.text.replaceAll('\n','\n    '))
    lines.push('Omitted','  '+omitted.join(' · '))
  }
  return lines.join('\n')
}
