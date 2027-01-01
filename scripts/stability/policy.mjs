import { assess,checkDecision } from '../../lang/feedback/compatibility.mjs'
import { execFileSync } from 'node:child_process'
import { lstatSync,readFileSync,readdirSync } from 'node:fs'
import { join } from 'node:path'

const records='scripts/stability/changes/'
const baseline='scripts/stability/baselines/'
const decisions='scripts/stability/decisions/'
export function reviewDiff(added,modified) {
  for (const path of modified) {
    if (path.startsWith(baseline) || path.startsWith(records) || path.startsWith(decisions) ||
        path==='scripts/stability/Adapter.crk' || path==='scripts/stability/probes.mjs')
      throw Error('Protected history changed: '+path)
  }
  const surfaces=[...added,...modified].filter(p=>/^(lang\/|site\/|package\.json$|docs\/|AGENTS.md$)/.test(p))
  if (surfaces.length && !added.some(p=>p.startsWith(records) && /^[a-z0-9-]+\.json$/.test(p.slice(records.length))))
    throw Error('Add a compatibility record for '+surfaces[0])
}

function readRecord(root,dir,file) {
  const path=join(root,dir,file)
  if (!lstatSync(join(root,dir)).isDirectory() || !lstatSync(path,{throwIfNoEntry:false})?.isFile())
    throw Error('Missing compatibility record '+dir+file)
  return JSON.parse(readFileSync(path,'utf8'))
}

// Keep subsections (including §56's migration decision) with their numbered heading.
function readLedger(root) {
  const entries=new Map()
  const source=readFileSync(join(root,'lang/DECISIONS.md'),'utf8')
  for (const part of source.split(/^##\s+/m)) {
    const number=Number(part.match(/^(\d+)\./)?.[1])
    if (!number) continue
    if (entries.has(number)) throw Error('Duplicate decision §'+number)
    entries.set(number,part)
  }
  return entries
}

function linkedSections(text) {
  // Existing records use both "decision 54" and "lang/DECISIONS.md §56".
  const plain=text.replace(/[*_`]/g,'')
  const refs=/\b(?:decisions?\.md[\s#§:,-]*(?:section\s+)?|decision\s+[§#]?\s*)(\d+)\b/gi
  const numbers=new Set([...plain.matchAll(refs)].map(match=>Number(match[1])))
  if (/\bdecisions\.md\b/i.test(plain)) {
    for (const match of plain.matchAll(/§\s*(\d+)\b(?!\.\d)/g)) numbers.add(Number(match[1]))
    if (!numbers.size) throw Error('Expected numbered lang/DECISIONS.md reference')
  }
  return numbers
}

// Recognize affirmative class labels, including Markdown emphasis and D/E.
// Prose is a cross-check. Only the structured, scoped decision grants approval.
function declarations(text) {
  const plain=text.replace(/[*_`"]/g,'').replace(/\s+/g,' ')
  const levels=new Set()
  const labels=/\bclass(?:ification)?(?: is)?[ :=-]+([A-E]\b(?: *(?:\/|or|and) *[A-E]\b)*)/gi
  for (const match of plain.matchAll(labels)) {
    const prefix=plain.slice(0,match.index)
    const suffix=plain.slice(match.index+match[0].length)
    if (/\b(?:not|no|neither|nor|isn't|without) (?:an? )?$/i.test(prefix) ||
        /^ (?:does not apply|is not applicable)\b/i.test(suffix)) continue
    for (const level of match[1].toUpperCase().split(/ *(?:\/|OR|AND) */)) levels.add(level)
  }
  return levels
}

function approvalFor(root,id,row,section) {
  if (!row.decision) throw Error(id+' requires an approved compatibility decision')
  const file=row.decision+'.json'
  const approval=checkDecision(readRecord(root,decisions,file))
  const entry=section(approval.section)
  if (approval.class!==row.class || approval.assessment!==id ||
      !declarations(entry).has(row.class) || !entry.includes('](../'+decisions+file+')'))
    throw Error(id+' does not match decision '+row.decision)
  return approval
}

function reviewFiles(files,root) {
  const all=new Map(),corrections=new Map(),approvals=new Map()
  let ledger
  function section(number) {
    ledger??=readLedger(root)
    if (!ledger.has(number)) throw Error('Missing lang/DECISIONS.md §'+number)
    return ledger.get(number)
  }

  // Validate every row before applying corrections, regardless of filename order.
  for (const [file,rows] of files) {
    if (!Array.isArray(rows) || !rows.length) throw Error('Expected compatibility assessments in '+file)
    for (const [index,row] of rows.entries()) {
      const id=file+'#'+(index+1)
      all.set(id,assess(row))
      if (row.class<'D') {
        if (row.decision || row.supersedes) throw Error(id+' needs a D or E correction')
        continue
      }
      approvals.set(id,approvalFor(root,id,row,section))
      for (const prior of row.supersedes??[]) {
        if (corrections.has(prior)) throw Error('Already superseded: '+prior)
        corrections.set(prior,id)
      }
    }
  }
  for (const [prior,id] of corrections) {
    if (!all.has(prior) || all.get(prior).class>=all.get(id).class)
      throw Error(id+' cannot supersede '+prior)
  }
  for (const [id,row] of all) {
    const approval=approvals.get(corrections.get(id)??id)
    const check=(text,number)=>{
      for (const level of declarations(text)) {
        if (level>row.class && !(approval?.class===level && (!number || approval.section===number)))
          throw Error(id+' declares class '+level+(number?' in §'+number:'')+' but is labelled '+row.class)
      }
    }
    const links=new Set()
    for (const [key,text] of Object.entries(row)) {
      if (['decision','supersedes','class'].includes(key)) continue
      check(text)
      for (const number of linkedSections(text)) links.add(number)
    }
    if (approvals.has(id)) links.add(approvals.get(id).section)
    for (const number of links) check(section(number),number)
  }
}

export function reviewRecords(rows,root=process.cwd(),file='assessment.json') {
  reviewFiles([[file,rows]],root)
}

export function policy(root,base) {
  if (base) {
    if (!/^[a-f0-9]{40}$/.test(base)) throw Error('Expected full base commit')
    const paths=filter=>execFileSync('git',['diff','--no-renames','--name-only','-z','--diff-filter='+filter,base,'HEAD','--'],
      {cwd:root,encoding:'utf8'}).split('\0').filter(Boolean)
    reviewDiff(paths('A'),paths('a'))
  }
  const files=readdirSync(join(root,records)).filter(f=>f.endsWith('.json')).sort()
  if (!files.length) throw Error('Missing compatibility assessments')
  reviewFiles(files.map(file=>[file,readRecord(root,records,file)]),root)
  return files
}
