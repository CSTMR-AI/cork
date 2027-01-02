import { relative, sep } from 'node:path'
import { impactGraph, affected } from './impact-graph.mjs'

const compare = (a,b) => a < b ? -1 : a > b ? 1 : 0
const claimLists = {test:'tests',law:'laws',contract:'contracts'}
const limits = [
  'Manifest settings, compiler upgrades, package adapters and external database state are not compared.',
  'Impact lists what may be affected. It runs no check and reports no verification result.',
  'Checks that verify generates for derived instances are not listed.'
]

function select(graph,target) {
  if (graph.nodes.has(target)) return target
  const matches = [...graph.nodes.keys()].filter(name=>name.endsWith('.'+target)).sort(compare)
  if (matches.length === 1) return matches[0]
  throw new SyntaxError(matches.length ? 'ambiguous '+target+'. Use '+matches.join(' or ')
    : 'unknown declaration '+target)
}

export function impactReport(data,{declaration}) {
  const {project,revision,checked} = data
  const after = impactGraph(checked)
  const changed = [[select(after,declaration),'selected']]

  // Checked facts, declared checks and authored commentary stay apart.
  const facts = {callers:{direct:[],transitive:[]},tables:[],views:[],capabilities:[]}
  const checks = {laws:[],tests:[],contracts:[]}
  const report = {revision,changed:[],facts,checks,limits}
  const reached = new Map(), roots = new Set(changed.map(([name])=>name))
  function reach(name,item) {
    const current = reached.get(name)
    if (!current || current.conservative && !item.conservative) reached.set(name,item)
  }
  for (const [name,change] of changed) {
    const node = after.nodes.get(name)
    report.changed.push({name,kind:node.kind,change,
      location:{file:relative(project.root,node.file).split(sep).join('/'),line:node.line}})
    // A selected claim is itself something to run.
    reach(name,{node,path:[{name,edge:'changed'}],conservative:false})
  }
  for (const [name,item] of affected(after,[...roots])) reach(name,{...item,node:after.nodes.get(name)})
  const items = [...reached].sort(([a],[b])=>compare(a,b))
  for (const [name,{node,...found}] of items) {
    const item = {name,kind:node.kind,...found}
    if (claimLists[node.kind]) checks[claimLists[node.kind]].push({...item,status:'not run'})
    // A selected table stays listed, so its owner is shown.
    else if (roots.has(name) && node.kind !== 'table') continue
    else if (node.kind === 'table') facts.tables.push({...item,owner:name.slice(0,name.lastIndexOf('.'))})
    else if (node.kind === 'view') facts.views.push(item)
    else facts.callers[item.path.length === 2 ? 'direct' : 'transitive'].push(item)
  }
  facts.capabilities = capabilities(items)
  return report
}

// The services the changed and affected declarations need, each explained by
// its most certain, then shortest, user.
function capabilities(reached) {
  const found = new Map()
  const better = (a,b)=>a.conservative-b.conservative || a.path.length-b.path.length
  for (const [,{node,path,conservative}] of reached) for (const service of node.needs) {
    const item = {name:service,conservative,path:[...path,{name:service,edge:'needs'}]}
    if (!found.has(service) || better(item,found.get(service)) < 0) found.set(service,item)
  }
  return [...found.values()].sort((a,b)=>compare(a.name,b.name))
}

export function impactText({revision,changed,facts,checks,limits}) {
  const lines = ['Revision '+revision,'Changed']
  if (!changed.length) lines.push('  none. No execution impact.')
  for (const c of changed) lines.push('  '+c.kind+' '+c.name+' ('+c.change+') '+c.location.file+':'+c.location.line)
  function section(title,items) {
    lines.push('  '+title)
    if (!items.length) lines.push('    none')
    for (const item of items) lines.push('    '+item.name+(item.owner ? ' owned by '+item.owner : '')+
      (item.conservative ? ' (conservative)' : '')+(item.status ? ' — '+item.status : ''),
      '      via '+item.path.map((step,i)=>(i ? step.edge+' ' : '')+step.name).join(' -> '))
  }
  lines.push('Checked facts')
  section('Direct callers',facts.callers.direct)
  section('Transitive callers',facts.callers.transitive)
  section('Tables',facts.tables)
  section('Views',facts.views)
  section('Service capabilities',facts.capabilities)
  lines.push('Declared checks')
  section('Laws',checks.laws)
  section('Tests',checks.tests)
  section('Contracts',checks.contracts)
  lines.push('Limits',...limits.map(text=>'  '+text))
  // A title is free text. One item stays on one line.
  return lines.map(line=>line.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g,
    c=>({'\n':'\\n','\r':'\\r','\t':'\\t'})[c] ?? '\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))).join('\n')
}
