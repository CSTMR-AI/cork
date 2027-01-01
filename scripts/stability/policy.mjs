import { baseline,checkDirectories,checkPath,decisions,decode,parseJSON,readRecord,recordFiles,recordPath,records } from './records.mjs'
import { ledgerSections } from './ledger.mjs'
import { createHash } from 'node:crypto'
import { assessRecord,checkDecision,recordName } from '../../lang/feedback/compatibility.mjs'
import { hash,list,object,text,validate } from '../../lang/feedback/schema.mjs'
import { execFileSync } from 'node:child_process'
import { lstatSync,readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

const approverFile='scripts/stability/approvers.json'
const historyFile='scripts/stability/history.json'
const manifestFile='scripts/stability/legacy-manifest.json'
const manifestSchema=object({records:list(object({path:text,sha256:hash}))})
const sha256=data=>createHash('sha256').update(data).digest('hex')

// Pin these inputs even when the Git base predates their introduction.
// Subsequent PRs must also leave the base copies untouched (reviewDiff).
function readApprovers(root) {
  const seed=['Daniel Groch (architecture owner)']
  const source=readFileSync(recordPath(root,approverFile),'utf8')
  if (source!==JSON.stringify(seed,null,2)+'\n') throw Error('Expected seeded '+approverFile)
  return seed
}

function readPinned(root,file,digest) {
  const source=readFileSync(recordPath(root,file))
  if (sha256(source)!==digest) throw Error('Expected pinned '+file)
  return parseJSON(decode(source),file.startsWith(records))
}

export function readHistory(root) {
  return readPinned(root,historyFile,'8e8ca7ef897508ca825ed89fb536c675cd2ce355bfba5619387d5f9d9602f994')
}

export function reviewDiff(added,modified) {
  for (const path of [...added,...modified]) checkPath(path)
  for (const path of modified) {
    if (path.startsWith(baseline) || path.startsWith(records) || path.startsWith(decisions) ||
        path===historyFile || path===approverFile || path===manifestFile ||
        path==='scripts/stability/Adapter.crk' || path==='scripts/stability/probes.mjs')
      throw Error('Protected history changed: '+path)
  }
  const surfaces=[...added,...modified].filter(p=>/^(lang\/|site\/|package\.json$|docs\/|AGENTS[.]md$)/.test(p))
  if (surfaces.length && !added.some(p=>p.startsWith(records) && recordName.test(p.slice(records.length))))
    throw Error('Add a compatibility record for '+surfaces[0])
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

function checkApproval(approvals,id,row) {
  if (!row.decision) throw Error(id+' requires an approved compatibility decision')
  const file=row.decision+'.json'
  const approval=approvals.get(file)
  if (!approval) throw Error('Missing or linked compatibility record '+decisions+file)
  if (!isDeepStrictEqual(approval.supersedes?.toSorted(),row.supersedes?.toSorted()))
    throw Error(id+' supersedes list does not match decision '+row.decision)
  if (approval.class!==row.class || approval.assessment!==id ||
      !row.decision_sections.includes(approval.section))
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
    if (!recordName.test(file)) throw Error('Invalid compatibility record '+file)
    if (!Array.isArray(values) || !values.length) throw Error('Expected compatibility assessments in '+file)
    for (const [i,row] of values.entries()) {
      if (row && typeof row==='object' && !Array.isArray(row) && !Object.hasOwn(row,'decision_sections') &&
          !Object.hasOwn(row,'rejects_previously_accepted_programs') && !Object.hasOwn(row,'changes_runtime_behaviour_of_accepted_programs'))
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
  const ref='refs/remotes/origin/'+(GITHUB_BASE_REF||'develop')
  if (!merge && lookup('check-ref-format',ref)===undefined) throw Error('Invalid target branch')
  const tip=lookup('rev-parse','--verify','--quiet',merge?'HEAD^1':ref)
  if (tip && (base===undefined || lookup('merge-base',base,tip)===base)) shared(tip)
  return commits
}

function legacyRows(root,commits,files,pins) {
  const pinned=file=>Object.hasOwn(pins,file)
  const legacy=new Set(unstructuredRows(files.filter(([file])=>pinned(file))).keys())
  const pending=unstructuredRows(files.filter(([file])=>!pinned(file)))
  if (pending.size && !commits.size)
    throw Error('Missing compatibility.decision_sections without target history. Fetch the target branch or use --base in a Git checkout.')
  const git=(...args)=>decode(execFileSync('git',args,{cwd:root}))
  for (const commit of commits) {
    if (!pending.size) break
    const paths=git('ls-tree','-z','--name-only',commit,'--',records).split('\0')
    const previous=unstructuredRows(paths.filter(Boolean).map(path=>
      [path.slice(records.length),parseJSON(git('show',commit+':'+path),true)]))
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
  const ledger=ledgerSections(root,approvals)
  function section(number) {
    if (!ledger.has(number)) throw Error('Missing lang/DECISIONS.md §'+number)
  }

  // Validate every row before applying corrections, regardless of filename order.
  for (const [file,rows] of files) {
    if (typeof file!=='string' || !recordName.test(file)) throw Error('Invalid compatibility record name')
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
      checkApproval(approvals,id,row)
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
    if (typeof probe!=='string' || !['D','E'].includes(minimum)) throw Error('Invalid probe or minimum')
    const targets=Object.hasOwn(coverage,probe) && coverage[probe]
    if (!targets?.length) throw Error(probe+' requires class '+minimum+' coverage')
    for (const id of targets) requireClass(id,minimum,probe)
  }
  // Index the validated JSON alone. Ledger text never supplies an association.
  const bySection=new Map()
  for (const [file,approval] of approvals) {
    if (!all.has(approval.assessment)) throw Error(file+' missing assessment '+approval.assessment)
    section(approval.section)
    for (const prior of approval.supersedes??[]) {
      if (!all.has(prior)) throw Error(file+' cannot supersede '+prior)
    }
    requireClass(approval.assessment,approval.class,file)
    if (!bySection.has(approval.section)) bySection.set(approval.section,[])
    bySection.get(approval.section).push(file)
  }
  for (const [id,row] of all) {
    for (const number of row.decision_sections) {
      for (const file of bySection.get(number)??[]) {
        requireClass(id,approvals.get(file).class,'§'+number+' decision '+file)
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

export function manifestPins(manifest) {
  validate(manifestSchema,manifest,manifestFile)
  if (!manifest.records.length) throw Error('Empty '+manifestFile)
  const pins=Object.create(null)
  for (const {path,sha256} of manifest.records) {
    const file=path.slice(records.length)
    if (!path.startsWith(records) || !recordName.test(file)) throw Error('Invalid path in '+manifestFile+': '+path)
    if (Object.hasOwn(pins,file)) throw Error('Duplicate path in '+manifestFile+': '+path)
    pins[file]=sha256
  }
  return pins
}

export function policy(root,base,probes=[]) {
  const manifest=readPinned(root,manifestFile,'9effd32c1c92405502464c945511a20352ef8e993efc28073cbcddd2a0ee027d')
  return reviewTree(root,manifestPins(manifest),base,probes)
}

export function reviewTree(root,pins,base,probes=[]) {
  checkDirectories(root)
  const {coverage}=readHistory(root)
  if (base!==undefined && (typeof base!=='string' || !/^[a-f0-9]{40}$/.test(base))) throw Error('Expected full base commit')
  const commits=targetHistory(root,base)
  if (base!==undefined) for (const commit of commits) {
    const paths=filter=>decode(execFileSync('git',['diff','--no-renames','--name-only','-z','--diff-filter='+filter,commit,'HEAD','--'],
      {cwd:root})).split('\0').filter(Boolean)
    reviewDiff(paths('A'),paths('a'))
  }
  const files=recordFiles(root,records)
  if (!files.length) throw Error('Missing compatibility assessments')
  // Enforce every pin before granting defaults, even for fully structured rows.
  for (const file of Object.keys(pins)) {
    if (!files.includes(file)) throw Error('Missing pinned '+records+file)
  }
  const assessments=files.map(file=>[file,Object.hasOwn(pins,file)
    ? readPinned(root,records+file,pins[file]) : readRecord(root,records,file)])
  reviewFiles(assessments,root,{legacy:legacyRows(root,commits,assessments,pins),probes,coverage})
  return files
}
