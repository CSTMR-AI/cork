import MarkdownIt from 'markdown-it'
import { createHash } from 'node:crypto'
import { assessRecord,checkDecision } from '../../lang/feedback/compatibility.mjs'
import { execFileSync } from 'node:child_process'
import { lstatSync,readFileSync,readdirSync,realpathSync } from 'node:fs'
import { resolve,sep } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

const records='scripts/stability/changes/'
const baseline='scripts/stability/baselines/'
const decisions='scripts/stability/decisions/'
const approverFile='scripts/stability/approvers.json'
const historyFile='scripts/stability/history.json'
const sha256=data=>createHash('sha256').update(data).digest('hex')

// Neither file existed at introduction. Pin both even without a Git base.
// Subsequent PRs must also leave the base copies untouched (reviewDiff).
function readApprovers(root) {
  const seed=['Daniel Groch (architecture owner)']
  const source=readFileSync(recordPath(root,approverFile),'utf8')
  if (source!==JSON.stringify(seed,null,2)+'\n') throw Error('Expected seeded '+approverFile)
  return JSON.parse(source)
}

export function readHistory(root) {
  const source=readFileSync(recordPath(root,historyFile))
  if (sha256(source)!=='8e8ca7ef897508ca825ed89fb536c675cd2ce355bfba5619387d5f9d9602f994')
    throw Error('Expected pinned '+historyFile)
  return JSON.parse(source)
}

export function reviewDiff(added,modified) {
  for (const path of modified) {
    if (path.startsWith(baseline) || path.startsWith(records) || path.startsWith(decisions) ||
        path===historyFile || path===approverFile ||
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

function readDecisions(root) {
  const approvers=readApprovers(root)
  const approvals=new Map()
  if (lstatSync(resolve(root,decisions),{throwIfNoEntry:false})) {
    for (const file of recordFiles(root,decisions))
      approvals.set(file,checkDecision(readRecord(root,decisions,file),approvers))
  }
  return approvals
}

function checkApproval(approvals,id,row,section) {
  if (!row.decision) throw Error(id+' requires an approved compatibility decision')
  const file=row.decision+'.json'
  const approval=approvals.get(file)
  if (!approval) throw Error('Missing or linked compatibility record '+decisions+file)
  if (!isDeepStrictEqual(approval.supersedes?.toSorted(),row.supersedes?.toSorted()))
    throw Error(id+' supersedes list does not match decision '+row.decision)
  const entry=section(approval.section)
  if (approval.class!==row.class || approval.assessment!==id ||
      !row.decision_sections.includes(approval.section) || !entry.has('../'+decisions+file))
    throw Error(id+' does not match decision '+row.decision)
}

// These four citations preserve the old ledger checks. They grant no exemptions.
const citations=new Map([
  ['m1-qualifier-binding.json#1',52],['m1-shared-names.json#1',53],
  ['m1-prelude-and-export-signatures.json#1',54],['m1-record-privacy-and-export-heads.json#1',56]
])

function unstructuredRows(files) {
  const rows=new Map()
  for (const [file,values] of files) {
    if (!Array.isArray(values) || !values.length) throw Error('Expected compatibility assessments in '+file)
    for (const [i,row] of values.entries()) {
      if (row && typeof row==='object' && !('decision_sections' in row) &&
          !('rejects_previously_accepted_programs' in row) && !('changes_runtime_behaviour_of_accepted_programs' in row))
        rows.set(file+'#'+(i+1),row)
    }
  }
  return rows
}

function targetHistory(root,base) {
  const commits=new Set()
  // An archive may itself be inside another repository. Never borrow its refs.
  if (!lstatSync(resolve(root,'.git'),{throwIfNoEntry:false})) {
    if (base!==undefined) throw Error('Expected Git history for --base')
    return commits
  }
  function lookup(...args) {
    try {
      return execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim()
    } catch (error) {
      if (error.status!==1) throw error
      // Missing optional ref or no common ancestor.
    }
  }
  const shared=tip=>{
    const ancestor=lookup('merge-base','HEAD',tip)
    if (ancestor) commits.add(ancestor)
  }
  if (base!==undefined) {
    commits.add(base)
    shared(base)
  }

  // Only GitHub's exact PR merge checkout has a known parent order. In a
  // local merge the PR itself may be the first parent.
  const {GITHUB_EVENT_NAME,GITHUB_REF,GITHUB_SHA,GITHUB_BASE_REF}=process.env
  const merge=GITHUB_EVENT_NAME==='pull_request' && /^refs\/pull\/\d+\/merge$/.test(GITHUB_REF) &&
    GITHUB_SHA===lookup('rev-parse','HEAD')
  const tip=lookup('rev-parse','--verify','--quiet',merge?'HEAD^1':'refs/remotes/origin/'+(GITHUB_BASE_REF||'develop'))
  if (tip && (base===undefined || lookup('merge-base',base,tip)===base)) shared(tip)
  return commits
}

function legacyRows(root,commits,files) {
  const pending=unstructuredRows(files)
  if (pending.size && !commits.size)
    throw Error('Missing compatibility.decision_sections without target history. Fetch the target branch or use --base in a Git checkout.')
  const legacy=new Set()
  const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'})
  for (const commit of commits) {
    if (!pending.size) break
    const paths=git('ls-tree','-z','--name-only',commit,'--',records).split('\0')
    const previous=unstructuredRows(paths.filter(path=>path.endsWith('.json')).map(path=>
      [path.slice(records.length),JSON.parse(git('show',commit+':'+path))]))
    for (const [id,row] of pending) {
      if (isDeepStrictEqual(previous.get(id),row)) {
        legacy.add(id)
        pending.delete(id)
      }
    }
  }
  return legacy
}

function reviewFiles(files,root,{legacy=new Set(),probes=[],coverage={}}={}) {
  const approvals=readDecisions(root)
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
      const row=assessRecord(legacy.has(id) ? {
        decision_sections:citations.has(id) ? [citations.get(id)] : [],
        rejects_previously_accepted_programs:false,
        changes_runtime_behaviour_of_accepted_programs:false,...value
      } : value)
      all.set(id,row)
      for (const number of row.decision_sections) section(number)
      if (row.class<'D') {
        if (row.decision || row.supersedes) throw Error(id+' needs a D or E correction')
        continue
      }
      checkApproval(approvals,id,row,section)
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
  const minimums=new Map()
  function requireClass(id,minimum,reason) {
    const current=minimums.get(id)
    if (!current || current.minimum<minimum) minimums.set(id,{minimum,reason})
  }
  for (const [id,row] of all) {
    if (row.changes_runtime_behaviour_of_accepted_programs) requireClass(id,'E','runtime change')
    else if (row.rejects_previously_accepted_programs) requireClass(id,'D','rejection')
  }
  for (const {probe,minimum} of probes) {
    const targets=coverage[probe]
    if (!targets?.length) throw Error(probe+' requires class '+minimum+' coverage')
    for (const id of targets) requireClass(id,minimum,probe)
  }
  // Decisions constrain rows in both directions, even without a row.decision.
  const linked=new Map()
  for (const [file,approval] of approvals) {
    linked.set('../'+decisions+file,approval)
    if (all.has(approval.assessment)) requireClass(approval.assessment,approval.class,file)
  }
  for (const [id,row] of all) {
    for (const number of row.decision_sections) {
      for (const href of section(number)) {
        const approval=linked.get(href)
        if (approval) requireClass(id,approval.class,'§'+number+' links '+href)
      }
    }
  }

  // Check each direct correction against its target. It also has its own minimum.
  for (const [id,{minimum,reason}] of minimums) {
    const effective=corrections.get(id)??id
    const level=all.get(effective)?.class
    const source=effective===id ? id : effective+' correcting '+id
    if (!level || level<minimum)
      throw Error(source+' '+reason+' requires at least class '+minimum+' (found '+(level??'no record')+')')
  }
}

export function reviewRecords(rows,root=process.cwd(),file='assessment.json') {
  reviewFiles([[file,rows]],root)
}

export function policy(root,base,probes=[]) {
  const {coverage}=readHistory(root)
  if (base!==undefined && !/^[a-f0-9]{40}$/.test(base)) throw Error('Expected full base commit')
  const commits=targetHistory(root,base)
  if (base!==undefined) for (const commit of commits) {
    const paths=filter=>execFileSync('git',['diff','--no-renames','--name-only','-z','--diff-filter='+filter,commit,'HEAD','--'],
      {cwd:root,encoding:'utf8'}).split('\0').filter(Boolean)
    reviewDiff(paths('A'),paths('a'))
  }
  const files=recordFiles(root,records)
  if (!files.length) throw Error('Missing compatibility assessments')
  const assessments=files.map(file=>[file,readRecord(root,records,file)])
  reviewFiles(assessments,root,{legacy:legacyRows(root,commits,assessments),probes,coverage})
  return files
}
