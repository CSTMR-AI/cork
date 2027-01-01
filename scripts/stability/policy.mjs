import MarkdownIt from 'markdown-it'
import history from './history.json' with {type:'json'}
import { assessRecord,checkDecision } from '../../lang/feedback/compatibility.mjs'
import { execFileSync } from 'node:child_process'
import { lstatSync,readFileSync,readdirSync,realpathSync } from 'node:fs'
import { resolve,sep } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

const records='scripts/stability/changes/'
const baseline='scripts/stability/baselines/'
const decisions='scripts/stability/decisions/'
export function reviewDiff(added,modified) {
  for (const path of modified) {
    if (path.startsWith(baseline) || path.startsWith(records) || path.startsWith(decisions) ||
        path==='scripts/stability/history.json' || path==='scripts/stability/Adapter.crk' || path==='scripts/stability/probes.mjs')
      throw Error('Protected history changed: '+path)
  }
  const surfaces=[...added,...modified].filter(p=>/^(lang\/|site\/|package\.json$|docs\/|AGENTS.md$)/.test(p))
  if (surfaces.length && !added.some(p=>p.startsWith(records) && /^[a-z0-9-]+\.json$/.test(p.slice(records.length))))
    throw Error('Add a compatibility record for '+surfaces[0])
}

function recordPath(root,name,directory=false) {
  // resolve strips the trailing slash that would make lstat follow a directory
  // link. Require the exact location under the canonical root even for ancestors.
  const base=realpathSync(root)
  const path=resolve(base,name)
  const stat=lstatSync(path,{throwIfNoEntry:false})
  if (!path.startsWith(base+sep) || !(directory ? stat?.isDirectory() : stat?.isFile()) || realpathSync(path)!==path)
    throw Error('Missing or linked compatibility record '+name)
  return path
}

function readRecord(root,dir,file) {
  return JSON.parse(readFileSync(recordPath(root,dir+file),'utf8'))
}

function recordFiles(root,dir) {
  const files=[]
  for (const entry of readdirSync(recordPath(root,dir,true),{withFileTypes:true})) {
    if (!entry.name.endsWith('.json')) continue
    if (!entry.isFile()) throw Error('Expected regular compatibility record '+dir+entry.name)
    files.push(entry.name)
  }
  return files.sort()
}

// Only numbered top-level H2s and actual Markdown links have policy meaning.
function ledgerEntries(source) {
  const entries=new Map()
  const tokens=new MarkdownIt().parse(source,{})
  let links
  for (const [index,token] of tokens.entries()) {
    if (token.type!=='inline') continue
    const open=tokens[index-1]
    if (open.type==='heading_open' && open.level===0 && open.tag==='h2') {
      const title=token.children.map(child=>child.content).join('')
      const number=Number(title.match(/^(\d+)\./)?.[1])
      if (number) {
        if (entries.has(number)) throw Error('Duplicate decision §'+number)
        links=new Set()
        entries.set(number,links)
      }
    }
    for (const child of token.children) if (child.type==='link_open') links?.add(child.attrGet('href'))
  }
  return entries
}

function checkApproval(root,id,row,section) {
  if (!row.decision) throw Error(id+' requires an approved compatibility decision')
  const file=row.decision+'.json'
  const approval=checkDecision(readRecord(root,decisions,file))
  if (!isDeepStrictEqual(approval.supersedes?.toSorted(),row.supersedes?.toSorted()))
    throw Error(id+' supersedes list does not match decision '+row.decision)
  const entry=section(approval.section)
  if (approval.class!==row.class || approval.assessment!==id ||
      !row.decision_sections.includes(approval.section) || !entry.has('../'+decisions+file))
    throw Error(id+' does not match decision '+row.decision)
}

function reviewFiles(files,root,probes=[]) {
  const all=new Map(),corrections=new Map()
  const ledger=ledgerEntries(readFileSync(recordPath(root,'lang/DECISIONS.md'),'utf8'))
  function section(number) {
    if (!ledger.has(number)) throw Error('Missing lang/DECISIONS.md §'+number)
    return ledger.get(number)
  }

  // Validate every row before applying corrections, regardless of filename order.
  for (const [file,rows] of files) {
    if (!Array.isArray(rows) || !rows.length) throw Error('Expected compatibility assessments in '+file)
    for (const [index,value] of rows.entries()) {
      const id=file+'#'+(index+1)
      const legacy=history.legacy_sections[id]
      const row=assessRecord(legacy ? {
        decision_sections:legacy,rejects_previously_accepted_programs:false,
        changes_runtime_behaviour_of_accepted_programs:false,...value
      } : value)
      all.set(id,row)
      for (const number of row.decision_sections) section(number)
      if (row.class<'D') {
        if (row.decision || row.supersedes) throw Error(id+' needs a D or E correction')
        continue
      }
      checkApproval(root,id,row,section)
      for (const prior of row.supersedes??[]) {
        if (prior.startsWith(file+'#') && !all.has(prior)) throw Error(id+' cannot supersede '+prior)
        if (corrections.has(prior)) throw Error('Already superseded: '+prior)
        corrections.set(prior,id)
      }
    }
  }
  for (const [prior,id] of corrections) {
    if (!all.has(prior) || all.get(prior).class>=all.get(id).class)
      throw Error(id+' cannot supersede '+prior)
  }
  function requireClass(id,minimum,reason) {
    const effective=corrections.get(id)??id
    const level=all.get(effective)?.class
    if (!level || level<minimum)
      throw Error(effective+' '+reason+' requires at least class '+minimum+' (found '+(level??'no record')+')')
  }
  for (const [id,row] of all) {
    if (row.changes_runtime_behaviour_of_accepted_programs) requireClass(id,'E','runtime change')
    else if (row.rejects_previously_accepted_programs) requireClass(id,'D','rejection')
  }
  for (const {probe,minimum} of probes) {
    const targets=history.coverage[probe]
    if (!targets?.length) throw Error(probe+' requires class '+minimum+' coverage')
    for (const id of targets) requireClass(id,minimum,probe)
  }
}

export function reviewRecords(rows,root=process.cwd(),file='assessment.json') {
  reviewFiles([[file,rows]],root)
}

export function policy(root,base,probes=[]) {
  if (base) {
    if (!/^[a-f0-9]{40}$/.test(base)) throw Error('Expected full base commit')
    const paths=filter=>execFileSync('git',['diff','--no-renames','--name-only','-z','--diff-filter='+filter,base,'HEAD','--'],
      {cwd:root,encoding:'utf8'}).split('\0').filter(Boolean)
    reviewDiff(paths('A'),paths('a'))
  }
  // Check even decisions that no assessment references yet.
  if (lstatSync(resolve(root,decisions),{throwIfNoEntry:false})) recordFiles(root,decisions)
  const files=recordFiles(root,records)
  if (!files.length) throw Error('Missing compatibility assessments')
  reviewFiles(files.map(file=>[file,readRecord(root,records,file)]),root,probes)
  return files
}
