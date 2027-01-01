import { assess,checkDecision } from '../../lang/feedback/compatibility.mjs'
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
        path==='scripts/stability/Adapter.crk' || path==='scripts/stability/probes.mjs')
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

// Keep subsections (including §56's migration decision) with their numbered heading.
function readLedger(root) {
  const entries=new Map()
  const source=readFileSync(recordPath(root,'lang/DECISIONS.md'),'utf8')
  for (const part of source.split(/^##\s+/m)) {
    const number=Number(part.match(/^(\d+)\./)?.[1])
    if (!number) continue
    if (entries.has(number)) throw Error('Duplicate decision §'+number)
    entries.set(number,part)
  }
  return entries
}

// Yield as we go so even a very large range stops at the first missing entry.
function* linkedSections(text) {
  const plain=text.replace(/[*_`]/g,'')
  const ledger=/\bdecisions\.md\b/i.test(plain)
  const refs=/\bdecisions?(?:\.md)?\b|§+/gi
  const first=/[\s#§:,-]*(?:sections?\s+)?(\d+)\b(?!\.\d)/iy
  const next=/\s*(,\s*(?:and\b|or\b)?|and\b|or\b|&|[-–—]|to\b|through\b)\s*[§#]*\s*(\d+)\b(?!\.\d)/iy
  let found=false
  for (let match; (match=refs.exec(plain));) {
    // A standalone § may refer to the specification unless the ledger is named.
    if (!ledger && match[0]==='§') continue
    first.lastIndex=refs.lastIndex
    const start=first.exec(plain)
    if (!start) continue
    found=true
    let number=Number(start[1])
    yield number
    refs.lastIndex=next.lastIndex=first.lastIndex
    for (let item; (item=next.exec(plain));) {
      refs.lastIndex=next.lastIndex
      const end=Number(item[2])
      if (/^(?:[-–—]|to|through)$/i.test(item[1])) {
        if (!Number.isSafeInteger(end) || end<number) throw Error('Invalid decision range §'+number+'–'+end)
        while (number<end) yield ++number
      } else {
        number=end
        yield number
      }
    }
  }
  if (ledger && !found) throw Error('Expected numbered lang/DECISIONS.md reference')
}

// Recognize affirmative class labels in both assessments and ledger entries.
// Keep the words between a label and its value bounded to declaration grammar.
function declarations(text) {
  const plain=text.replace(/[*_`"'“”‘’]/g,'').replace(/[()\s]+/g,' ')
  const levels=new Set()
  const labels=/\b(?:class(?:es|ification)?|classified as)\b[ :=–—-]+(?:(?:is|are|was|becomes|now|currently|explicitly|as)\b[ :=–—-]+)*(?:an? )?([A-E])\b/gi
  const next=/ *(?:, *(?:(?:and|or)\b)?|(?:\/|and\b|or\b|nor\b) *(?:class )?) *([A-E])\b/iy
  for (let match; (match=labels.exec(plain));) {
    const values=[match[1]]
    next.lastIndex=labels.lastIndex
    for (let item; (item=next.exec(plain));) {
      values.push(item[1])
      labels.lastIndex=next.lastIndex
    }
    const prefix=plain.slice(0,match.index)
    const suffix=plain.slice(labels.lastIndex)
    if (/\b(?:not|no|neither|nor|isnt|without) (?:classified as )?(?:an? )?$/i.test(prefix) ||
        /^ (?:does not apply|is not applicable)\b/i.test(suffix)) continue
    for (const value of values) levels.add(value.toUpperCase())
  }
  return levels
}

function approvalFor(root,id,row,section) {
  if (!row.decision) throw Error(id+' requires an approved compatibility decision')
  const file=row.decision+'.json'
  const approval=checkDecision(readRecord(root,decisions,file))
  if (!isDeepStrictEqual(approval.supersedes?.toSorted(),row.supersedes?.toSorted()))
    throw Error(id+' supersedes list does not match decision '+row.decision)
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
  for (const [id,row] of all) {
    const approval=approvals.get(corrections.get(id)??id)
    const check=(text,number)=>{
      for (const level of declarations(text)) {
        if (level>row.class && !(approval?.class===level && (!number || approval.section===number)))
          throw Error(id+' declares class '+level+(number?' in §'+number:'')+' but is labelled '+row.class)
      }
    }
    for (const [key,text] of Object.entries(row)) {
      if (['decision','supersedes','class'].includes(key)) continue
      check(text)
      for (const number of linkedSections(text)) check(section(number),number)
    }
    const own=approvals.get(id)
    if (own) check(section(own.section),own.section)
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
  // Check even decisions that no assessment references yet.
  if (lstatSync(resolve(root,decisions),{throwIfNoEntry:false})) recordFiles(root,decisions)
  const files=recordFiles(root,records)
  if (!files.length) throw Error('Missing compatibility assessments')
  reviewFiles(files.map(file=>[file,readRecord(root,records,file)]),root)
  return files
}
