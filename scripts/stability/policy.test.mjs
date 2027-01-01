import test from 'node:test'
import assert from 'node:assert/strict'
import { copyFileSync,cpSync,linkSync,mkdirSync,mkdtempSync,readFileSync,renameSync,rmSync,symlinkSync,writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import history from './history.json' with {type:'json'}
import { compare,probeMinimums as minimums } from './contract.mjs'
import { baseline,parseJSON,recordFiles,readRecord } from './records.mjs'
import { manifestPins,policy,reviewDiff,reviewRecords,reviewTree } from './policy.mjs'
const probeMinimums=(base,current)=>minimums(base,current,history)
const base=JSON.parse(readFileSync(new URL('baselines/ce0e59f.json',import.meta.url)))
test('removing a contract, changing a wire value or renumbering diagnostics blocks compatibility',()=>{
  for (const section of Object.keys(base.contracts)) {
    const bad=structuredClone(base)
    delete bad.contracts[section][Object.keys(bad.contracts[section])[0]]
    assert.equal(compare(base,bad).ok,false,section)
  }
  const newer=structuredClone(base)
  newer.contracts.library['Extra.new']='() -> Int'
  assert.equal(compare(base,newer).ok,true)
  newer.contracts.behaviour.values[0][0]='Accept'
  newer.contracts.diagnostics.mismatch[0]='SOURCE_ERROR'
  assert.equal(compare(base,newer).differences.length,2)
})
test('history is append-only and compatible releases need evidence and migration notes',t=>{
  const {root}=fixture(t)
  const record='scripts/stability/changes/addition.json'
  reviewDiff([record],['lang/verify/cli.mjs'])
  assert.throws(()=>reviewDiff([],['lang/compiler/cli.mjs']))
  assert.throws(()=>reviewDiff([],['site/home.mjs']))
  assert.throws(()=>reviewDiff([record],['scripts/stability/baselines/ce0e59f.json']))
  assert.throws(()=>reviewDiff([], [record]))
  const row=example
  reviewRecords([row],root)
  for (const level of ['D','E','X']) assert.throws(()=>reviewRecords([{...row,class:level}],root))
  assert.throws(()=>reviewRecords([{...row,migration:' '}],root))
})

const [legacy]=JSON.parse(readFileSync(new URL('changes/cycle-01.json',import.meta.url)))
const example={...legacy,decision_sections:[],
  rejects_previously_accepted_programs:false,changes_runtime_behaviour_of_accepted_programs:false}
const rejection={...example,rejects_previously_accepted_programs:true}
const runtime={...example,changes_runtime_behaviour_of_accepted_programs:true}
const breaking={...rejection,class:'D',decision:'change',decision_sections:[56]}
function fixture(t) {
  const temp=mkdtempSync(join(tmpdir(),'cork-policy-'))
  const root=join(temp,'repo')
  t.after(()=>rmSync(temp,{recursive:true,force:true}))
  const folder=join(root,'scripts/stability')
  for (const dir of ['changes','decisions']) mkdirSync(join(folder,dir),{recursive:true})
  mkdirSync(join(root,'lang'))
  copyFileSync(new URL('history.json',import.meta.url),join(folder,'history.json'))
  writeFileSync(join(folder,'approvers.json'),JSON.stringify([approved.approved_by],null,2)+'\n')
  const ledger=text=>writeFileSync(join(root,'lang/DECISIONS.md'),text)
  ledger('## 55. Earlier\nNo change.\n## 56. Privacy\n## 57. Later')
  const rows=(name,...rows)=>writeFileSync(join(folder,'changes',name+'.json'),JSON.stringify(rows))
  const approve=data=>writeFileSync(join(folder,'decisions/change.json'),JSON.stringify(data))
  // Synthetic trees exercise the same checks with no pinned rows.
  return {root,folder,ledger,rows,approve,check:()=>reviewTree(root,{})}
}

const approved={
  class:'D',assessment:'new.json#1',section:56,
  affected_consumers:'Flat imports',deprecation:'Immediate on upgrade',
  migration:'Replace literals with a factory',verification:'Check both pins',rollback:'Restore the old tree',
  approved_by:'Daniel Groch (architecture owner)',approved_at:'2027-01-01T18:44+11:00'
}
const correction={...breaking,supersedes:['old.json#1']}

test('approved corrections raise only named rows and preserve all other validation',t=>{
  const {rows,approve,check}=fixture(t)
  rows('old',rejection,example)
  rows('new',correction)
  approve({...approved,supersedes:correction.supersedes})
  check()
  rows('old',example,rejection)
  assert.throws(check,/old.json#2.*class D/)
  rows('old',runtime)
  assert.throws(check,/class E/)
  rows('old',{...example,migration:' '})
  assert.throws(check,/migration/)
  rows('old',example)
  for (const supersedes of [['missing.json#1'],['old.json#2'],['new.json#1'],['old.json#1','old.json#1'],[]]) {
    rows('new',{...correction,supersedes})
    approve({...approved,supersedes})
    assert.throws(check,/supersed/i)
  }
  rows('new',{...example,supersedes:['old.json#1']})
  assert.throws(check)
})

test('D and E need a matching, scoped approval and complete migration details',t=>{
  const {rows,approve,check,folder}=fixture(t)
  for (const level of ['D','E']) {
    const row={...example,class:level,decision_sections:[level==='D'?56:57]}
    rows('new',row)
    assert.throws(check,/decision/)
    rows('new',{...row,decision:'change'})
    const valid={...approved,class:level,section:level==='D'?56:57}
    if (level==='E') valid.isolation='Separate compiler and runtime pins'
    approve(valid)
    check()
    for (const key of Object.keys(valid)) {
      const bad={...valid}
      delete bad[key]
      approve(bad)
      assert.throws(check,undefined,key)
      approve({...valid,[key]:'   '})
      assert.throws(check,undefined,key)
    }
    for (const bad of [{class:level==='D'?'E':'D'},{approved_at:'pending'},{assessment:'another.json#1'},{extra:true}]) {
      approve({...valid,...bad})
      assert.throws(check)
    }
    approve(valid)
    for (const decision of ['absent','../decisions/change','change.json']) {
      rows('new',{...row,decision})
      assert.throws(check)
    }
  }
  rows('new',{...example,class:'E',decision:'alias'})
  symlinkSync('change.json',join(folder,'decisions/alias.json'))
  assert.throws(check)
})

test('only the frozen rows may omit structured impact fields',t=>{
  const {root}=fixture(t)
  assert.throws(()=>reviewRecords([legacy],root,'cycle-01.json'),/decision_sections/)
  for (const key of ['decision_sections','rejects_previously_accepted_programs','changes_runtime_behaviour_of_accepted_programs']) {
    const row={...example}
    delete row[key]
    assert.throws(()=>reviewRecords([row],root),new RegExp(key))
    assert.throws(()=>reviewRecords([{...example,[key]:'false'}],root),new RegExp(key))
  }
  for (const decision_sections of [[0],[-1],[1.5],['55'],[55,55]]) {
    assert.throws(()=>reviewRecords([{...example,decision_sections}],root),/decision_sections/)
  }
})

test('impact flags set the minimum even when prose denies a break',t=>{
  const {rows,approve,check}=fixture(t)
  rows('new',{...rejection,impact:'No change'})
  assert.throws(check,/new.json#1.*class D/)
  rows('new',runtime)
  assert.throws(check,/new.json#1.*class E/)
  rows('new',{...breaking,changes_runtime_behaviour_of_accepted_programs:true})
  approve(approved)
  assert.throws(check,/new.json#1.*class E/)
})

for (const impact of [
  'Reclassified from C to E.',
  'Class: C → E.',
  'Classes: C (compiler), E (runtime).',
  'See lang/DECISIONS.md:\n- section 55\n- section 61',
  'See lang/DECISIONS.md section 55 for context and section 61 for the change.',
  'See lang/DECISIONS.md §§55 (context), 61 (impact).',
  'For this change, class D does not apply.',
  'Class E. See lang/DECISIONS.md §999.'
]) test('prose has no classification effect: '+impact,t=>{
  const {rows,ledger,check}=fixture(t)
  ledger('## 55. Earlier\n'+impact+'\n## 61. Later\nClass E.')
  rows('new',{...example,impact,decision_sections:[55],migration:impact,evidence:impact,
    regression:impact,rollback:impact,notes:impact})
  check()
})

test('check every structured section even without any ledger references',t=>{
  const {rows,ledger,check,approve}=fixture(t)
  rows('new',breaking)
  approve(approved)
  ledger('## 56. Change\n### Class E')
  check()
  ledger('## 56. Change\n## 56. Other')
  assert.throws(check,/Duplicate decision §56/)
  ledger('## 55. Earlier\n## 56. Change')
  rows('new',{...breaking,decision_sections:[55]})
  assert.throws(check,/does not match decision/)
  rows('new',{...example,decision_sections:[55,56,99]})
  assert.throws(check,/Missing .*§99/)
  // No row cites the missing section and no row selects this decision.
  rows('new',example)
  ledger('## 55. Earlier')
  assert.throws(check,/Missing .*§56/)
})

test('old probe observations set D for rejected checks and starts, E for runtime changes',()=>{
  const snapshot=JSON.parse(readFileSync(new URL('baselines/bcf8df0.json',import.meta.url)))
  const expected=[
    {probe:'diagnostics.hiddenLiteral',minimum:'D'},
    {probe:'diagnostics.hiddenRead',minimum:'D'},
    {probe:'behaviour.shortA',minimum:'D'},
    {probe:'behaviour.shortB',minimum:'D'},
    {probe:'behaviour.throwNull',minimum:'E'}
  ]
  for (const name of ['5750611','ce0e59f']) {
    const pin=JSON.parse(readFileSync(new URL('baselines/'+name+'.json',import.meta.url)))
    assert.deepEqual(probeMinimums(pin,snapshot),expected)
  }
  assert.deepEqual(probeMinimums(snapshot,snapshot),[])
  const accepted=structuredClone(snapshot)
  accepted.contracts.diagnostics.hiddenRead={status:0,issues:[]}
  accepted.contracts.behaviour.shortB='started'
  accepted.contracts.behaviour.throwNull=['returned','Ok',['42']]
  assert.deepEqual(probeMinimums(accepted,snapshot),[expected[1],expected[3],expected[4]])
  const changed=structuredClone(snapshot)
  changed.contracts.behaviour.values[0][3]='1'
  changed.contracts.behaviour.throwNull[2].causeIsNull=false
  changed.contracts.diagnostics.hiddenRead.issues=[]
  assert.deepEqual(probeMinimums(snapshot,changed),[
    {probe:'behaviour.values',minimum:'E'},{probe:'behaviour.throwNull',minimum:'E'}])
})

test('unrelated approvals cannot cover a probe and flags cannot lower its minimum',t=>{
  const {root,rows,approve}=fixture(t)
  const check=(probe,minimum)=>reviewTree(root,{},undefined,[{probe,minimum}])
  rows('m1-record-privacy-and-export-heads',example)
  rows('new',breaking)
  approve(approved)
  assert.throws(()=>check('diagnostics.hiddenRead','D'),/hiddenRead.*class D/)
  const supersedes=['m1-record-privacy-and-export-heads.json#1']
  rows('new',{...breaking,rejects_previously_accepted_programs:false,supersedes})
  approve({...approved,supersedes})
  check('diagnostics.hiddenRead','D')
  assert.throws(()=>check('diagnostics.hiddenRead','E'),/hiddenRead.*class E/)
  assert.throws(()=>check('behaviour.throwNull','E'),/throwNull.*class E/)
  assert.throws(()=>check('behaviour.values','E'),/values.*class E/)
})

test('both prior service records need coverage even if one has a correction',t=>{
  const {root,rows,approve}=fixture(t)
  const supersedes=['m1-visibility-and-dependencies.json#1']
  rows('m1-visibility-and-dependencies',example)
  rows('m1-supply-keys',example)
  rows('new',{...breaking,supersedes})
  approve({...approved,supersedes})
  const check=()=>reviewTree(root,{},undefined,[{probe:'behaviour.shortA',minimum:'D'}])
  assert.throws(check,/m1-supply-keys.json#1.*shortA.*class D/)
  supersedes.push('m1-supply-keys.json#1')
  rows('new',{...breaking,supersedes})
  approve({...approved,supersedes})
  check()
})

test('the host defect correction cannot cover a later integer division change',t=>{
  const {ledger,rows,approve,check}=fixture(t)
  ledger('## 61. Host defects (class E)\n[approval](../scripts/stability/decisions/change.json)')
  const file='breaking-preview-3.json'
  const prior='m2-scheduler-defects.json#1'
  rows('m2-scheduler-defects',example)
  rows('breaking-preview-3',example,example,
    {...example,class:'E',decision:'change',decision_sections:[61],supersedes:[prior,file+'#5']},example,
    {...runtime,impact:'Integer division now rounds to nearest.'})
  const host={...approved,class:'E',assessment:file+'#3',section:61,isolation:'Separate pins'}
  approve(host)
  assert.throws(check,/supersed/i)
  approve({...host,supersedes:[prior]})
  assert.throws(check,/supersed/i)
  approve({...host,supersedes:[prior,file+'#5']})
  assert.throws(check,/cannot supersede .*#5/)
})

test('approval must name exactly the corrected rows across files',t=>{
  const {rows,approve,check}=fixture(t)
  rows('old',example)
  rows('other',rejection)
  rows('new',{...correction,supersedes:['old.json#1','other.json#1']})
  approve(approved)
  assert.throws(check,/supersed/i)
  for (const supersedes of [['old.json#1'],['other.json#1','other.json#1'],['other.json#1','wrong.json#1']]) {
    approve({...approved,supersedes})
    assert.throws(check,/supersed/i)
  }
  approve({...approved,supersedes:['other.json#1','old.json#1']})
  check()
})

for (const path of ['decisions','changes','decisions/change.json','changes/new.json','..','decisions/unused.json','approvers.json','history.json']) {
  test('reject linked compatibility paths: '+path,t=>{
    const {root,folder,rows,approve,check}=fixture(t)
    rows('new',breaking)
    approve(approved)
    if (path==='decisions/unused.json') writeFileSync(join(folder,path),JSON.stringify(approved))
    check()
    const source=join(folder,path)
    const target=join(root,'../outside')
    renameSync(source,target)
    symlinkSync(target,source,path.endsWith('.json')?'file':'dir')
    assert.throws(check,/compatibility record/)
  })
}

for (const bad of [...['','\u200b','\u2800','NOT APPROVED','not approved',' Not  \t Approved ','TBD','none',
  'n/a','N/A',' pending ','unapproved','todo','na','-','N / A','T.B.D.','not-approved',
  'NOT APPROVED YET','NOT APPROVED\u2800','Approval pending','<TBD>','REJECTED',
  'daniel Groch (architecture owner)','Test reviewer'].map(approved_by=>({approved_by})),
  {approved_at:'2027-02-29T18:44+11:00'}]) {
  test('reject invalid '+JSON.stringify(bad),t=>{
    const {rows,approve,check}=fixture(t)
    rows('new',breaking)
    approve({...approved,approved_at:'2028-02-29T00:01+11:00'})
    check()
    approve({...approved,...bad})
    assert.throws(check,/approved_/)
  })
}

test('decisions and probe inputs are also append-only',()=>{
  for (const path of ['decisions/change.json','probes.mjs','history.json','approvers.json','legacy-manifest.json'])
    assert.throws(()=>reviewDiff([],['scripts/stability/'+path]),/Protected history changed/)
})

test('the breaking preview freezes both hidden accesses, both mixed supplies and the null defect',()=>{
  const snapshot=JSON.parse(readFileSync(new URL('baselines/bcf8df0.json',import.meta.url)))
  for (const [surface,key,previous] of [
    ['diagnostics','hiddenLiteral',{status:0,issues:[]}],
    ['diagnostics','hiddenRead',{status:0,issues:[]}],
    ['behaviour','shortA','started'],['behaviour','shortB','started'],
    ['behaviour','throwNull',['returned','Ok',['42']]]
  ]) {
    const changed=structuredClone(snapshot)
    changed.contracts[surface][key]=previous
    assert.equal(compare(snapshot,changed).ok,false,key)
  }
  const warning=structuredClone(snapshot)
  warning.contracts.diagnostics.hiddenRead.status=0
  assert.equal(compare(snapshot,warning).ok,false)
})

test('a decision cannot add or replace its own approver',t=>{
  const {folder,approve,rows,check}=fixture(t)
  rows('new',breaking)
  approve(approved)
  check()
  const approved_by='Another reviewer'
  approve({...approved,approved_by})
  for (const names of [[approved.approved_by,approved_by],[approved_by]]) {
    writeFileSync(join(folder,'approvers.json'),JSON.stringify(names,null,2)+'\n')
    assert.throws(check,/approvers.json/)
  }
})

function gitHistory(root) {
  const identity={GIT_AUTHOR_NAME:'Test',GIT_AUTHOR_EMAIL:'test@example.invalid',
    GIT_COMMITTER_NAME:'Test',GIT_COMMITTER_EMAIL:'test@example.invalid'}
  const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',env:{...process.env,...identity}}).trim()
  git('init','-q')
  const target=sha=>git('update-ref','refs/remotes/origin/'+(process.env.GITHUB_BASE_REF||'develop'),sha)
  function commit(message,...parents) {
    git('add','scripts/stability')
    const sha=git('commit-tree',git('write-tree'),'-m',message,...parents.flatMap(p=>['-p',p]))
    git('update-ref','HEAD',sha)
    return sha
  }
  const emptyBase=()=>git('commit-tree',git('write-tree'),'-m','before stability')
  return {commit,target,emptyBase}
}

test('only unchanged unstructured rows from the Git base get defaults',t=>{
  const {root,rows}=fixture(t)
  const {commit}=gitHistory(root)
  rows('prior',legacy,example)
  const sha=commit('prior assessments')
  const check=()=>reviewTree(root,{},sha)
  check()
  rows('prior',legacy,legacy)
  assert.throws(check,/decision_sections|Protected history/)
  rows('prior',legacy,example,legacy)
  assert.throws(check,/decision_sections|Protected history/)
  rows('prior',legacy,example)
  rows('compatibility-markdown',legacy)
  assert.throws(check,/decision_sections/)
})

for (const mode of ['stale --base','no base']) {
  test('PR #29 merge ref inherits the develop docs assessment with '+mode,t=>{
    const {root,rows}=fixture(t)
    const {commit,target}=gitHistory(root)
    rows('prior',legacy)
    const stale=commit('fc34e15')
    rows('compatibility-markdown',example)
    const pr=commit('7f3ee67',stale)
    const docs={...legacy,class:'A',regression:'lang/docs-examples.test.mjs'}
    const writeDocs=()=>rows('docs-syntax-idioms',docs)
    rmSync(join(root,'scripts/stability/changes/compatibility-markdown.json'))
    writeDocs()
    const tip=commit('0082bea',stale)
    target(tip)
    rows('compatibility-markdown',example)
    commit('refs/pull/29/merge',tip,pr)
    const check=()=>reviewTree(root,{},mode==='stale --base'?stale:undefined)
    check()
    rows('docs-syntax-idioms',{...docs,impact:'edited'})
    assert.throws(check,/decision_sections/)
    rows('docs-syntax-idioms',docs,docs)
    assert.throws(check,/decision_sections/)
    writeDocs()
    rows('compatibility-markdown',legacy)
    assert.throws(check,/decision_sections/)
    rows('compatibility-markdown',example)
    rows('new',docs)
    assert.throws(check,/decision_sections/)
  })

  test('a later develop advance exempts only shared target rows in either merge order with '+mode,t=>{
    const {root,rows}=fixture(t)
    const {commit,target}=gitHistory(root)
    rows('prior',legacy)
    const stale=commit('base')
    rows('next',legacy)
    const next=commit('another develop assessment',stale)
    rows('future',legacy)
    target(commit('develop moves again',next))
    rmSync(join(root,'scripts/stability/changes/future.json'))
    rmSync(join(root,'scripts/stability/changes/next.json'))
    rows('new',legacy)
    const pr=commit('PR adds an unstructured assessment',stale)
    rows('next',legacy)
    const check=()=>reviewTree(root,{},mode==='stale --base'?stale:undefined)
    for (const parents of [[pr,next],[next,pr]]) {
      commit('merge',...parents)
      assert.throws(check,/decision_sections/)
    }
    rows('new',example)
    check()
    rows('future',legacy)
    assert.throws(check,/decision_sections/)
  })
}

test('a stale base still protects files added by develop before the merge',t=>{
  const {root,rows}=fixture(t)
  const {commit,target}=gitHistory(root)
  rows('prior',legacy)
  const stale=commit('prior')
  rows('docs',legacy)
  const tip=commit('develop',stale)
  target(tip)
  rows('docs',example)
  commit('replace an inherited row with a structured one',tip)
  assert.throws(()=>reviewTree(root,{},stale),/Protected history changed/)
})

test('the GitHub merge checkout identifies the target parent even without a tracking ref',t=>{
  const {root,rows}=fixture(t)
  const {commit}=gitHistory(root)
  rows('prior',legacy)
  const stale=commit('prior')
  rows('docs',legacy)
  const tip=commit('develop',stale)
  rows('new',example)
  const merge=commit('GitHub merge',tip,stale)
  const run=()=>execFileSync(process.execPath,['--input-type=module','-e',
    `import {reviewTree} from '${new URL('./policy.mjs',import.meta.url)}'
      reviewTree(process.cwd(),{},'${stale}')
      reviewTree(process.cwd(),{})`],{cwd:root,stdio:'pipe',env:{...process.env,
      GITHUB_EVENT_NAME:'pull_request',GITHUB_REF:'refs/pull/29/merge',GITHUB_SHA:merge}})
  run()
  rows('new',legacy)
  assert.throws(run,/decision_sections/)
})

test('an archive without target history cannot attest unpinned rows',t=>{
  const {rows,check}=fixture(t)
  rows('prior',example)
  check()
  rows('prior',legacy)
  assert.throws(check,/decision_sections/)
})

function releaseTree(t) {
  const {root,folder,rows}=fixture(t)
  for (const dir of ['changes','decisions']) cpSync(new URL(dir,import.meta.url),join(folder,dir),{recursive:true})
  copyFileSync(new URL('../../lang/DECISIONS.md',import.meta.url),join(root,'lang/DECISIONS.md'))
  copyFileSync(new URL('legacy-manifest.json',import.meta.url),join(folder,'legacy-manifest.json'))
  return {root,folder,rows}
}

test('the legacy manifest requires unique canonical paths and exact SHA-256 digests',()=>{
  const path='scripts/stability/changes/example.json',sha256='a'.repeat(64)
  const entry={path,sha256}
  const pins=manifestPins({records:[entry]})
  assert.deepEqual(Object.entries(pins),[['example.json',sha256]])
  for (const manifest of [null,[],{},{'example.json':sha256},{records:null},{records:{}},{records:[]},
    {records:[entry],extra:true}])
    assert.throws(()=>manifestPins(manifest),/legacy-manifest/)
  for (const bad of [null,[],{path},{sha256},{...entry,extra:true}])
    assert.throws(()=>manifestPins({records:[bad]}),/legacy-manifest/)
  for (const bad of ['example.json','/'+path,'./'+path,'scripts/stability/decisions/example.json',
    'scripts/stability/changes/../changes/example.json',path.replaceAll('/','\\'),path.toUpperCase(),
    path.replace('example','Example'),path+'.bak',path+'\n',[path]])
    assert.throws(()=>manifestPins({records:[{path:bad,sha256}]}),/legacy-manifest/)
  for (const bad of [sha256.slice(1),sha256+'0',sha256.toUpperCase(),'g'.repeat(64),sha256+'\n',[sha256]])
    assert.throws(()=>manifestPins({records:[{path,sha256:bad}]}),/legacy-manifest/)
  for (const digest of [sha256,'b'.repeat(64)])
    assert.throws(()=>manifestPins({records:[entry,{path,sha256:digest}]}),/Duplicate/)
  assert.throws(()=>parseJSON('{"records":[{"path":"a","pa\\u0074h":"b"}]}'),/Duplicate/)
})

test('all 39 pinned rows pass without target history and against a base predating stability',t=>{
  const {root,folder,rows}=releaseTree(t)
  policy(root)
  const {emptyBase,commit}=gitHistory(root)
  const before=emptyBase()
  commit('introduce stability',before)
  const check=()=>policy(root,before)
  const files=check()
  const manifest=JSON.parse(readFileSync(join(folder,'legacy-manifest.json')))
  const old=files.filter(file=>JSON.parse(readFileSync(join(folder,'changes',file)))
    .some(row=>!Object.hasOwn(row,'decision_sections')))
  assert.equal(old.length,30)
  let count=0
  const expected=old.map(file=>{
    const bytes=readFileSync(join(folder,'changes',file))
    count+=JSON.parse(bytes).length
    return {path:'scripts/stability/changes/'+file,sha256:createHash('sha256').update(bytes).digest('hex')}
  })
  assert.deepEqual(manifest,{records:expected})
  assert.equal(count,39)
  rows('new',legacy)
  commit('copy a legacy row to a new file',before)
  assert.throws(check,/decision_sections/)
})

test('pinned rows still require all four historical ledger sections',t=>{
  const {root,folder,ledger}=fixture(t)
  copyFileSync(new URL('legacy-manifest.json',import.meta.url),join(folder,'legacy-manifest.json'))
  const manifest=JSON.parse(readFileSync(join(folder,'legacy-manifest.json')))
  for (const {path} of manifest.records)
    copyFileSync(new URL('../../'+path,import.meta.url),join(root,path))
  const sections=[52,53,54,56]
  const headings=sections.map(number=>'## '+number+'. Historical')
  ledger(headings.join('\n'))
  policy(root)
  for (const [index,section] of sections.entries()) {
    ledger(headings.toSpliced(index,1).join('\n'))
    assert.throws(()=>policy(root),new RegExp('Missing lang/DECISIONS.md §'+section))
  }
})

test('a pin requires the complete original file even when Git could supply defaults',t=>{
  const {root,folder,rows}=releaseTree(t)
  const {commit,emptyBase,target}=gitHistory(root)
  const before=emptyBase()
  const file=join(folder,'changes/cycle-01.json')
  const source=readFileSync(file,'utf8')
  writeFileSync(file,source+' ')
  const changed=commit('change only whitespace',before)
  assert.throws(()=>policy(root,before),/cycle-01.json/)
  target(changed)
  assert.throws(()=>policy(root),/cycle-01.json/)
  rows('cycle-01',example)
  assert.throws(()=>policy(root),/cycle-01.json/)
  renameSync(file,join(folder,'changes/moved.json'))
  assert.throws(()=>policy(root),/cycle-01.json/)
  rmSync(join(folder,'changes/moved.json'))
  assert.throws(()=>policy(root),/cycle-01.json/)
})

test('the manifest cannot expand on introduction or after it is committed',t=>{
  const {root,folder,rows}=releaseTree(t)
  const {commit,emptyBase}=gitHistory(root)
  const before=emptyBase()
  const original=commit('introduce stability',before)
  const path=join(folder,'legacy-manifest.json')
  const manifest=JSON.parse(readFileSync(path))
  rows('new',legacy)
  manifest.records.push({path:'scripts/stability/changes/new.json',
    sha256:createHash('sha256').update(readFileSync(join(folder,'changes/new.json'))).digest('hex')})
  writeFileSync(path,JSON.stringify(manifest,null,2)+'\n')
  commit('expand manifest',original)
  for (const ref of [before,original,undefined])
    assert.throws(()=>policy(root,ref),/legacy-manifest.json/)
  renameSync(path,join(folder,'moved.json'))
  assert.throws(()=>policy(root,before),/legacy-manifest.json/)
  rmSync(join(folder,'moved.json'))
  assert.throws(()=>policy(root,before),/legacy-manifest.json/)
})

function preview(t) {
  const {root,folder}=releaseTree(t)
  const snapshot=JSON.parse(readFileSync(new URL('baselines/bcf8df0.json',import.meta.url)))
  const {commit,target}=gitHistory(root)
  target(commit('preview assessments'))
  const check=()=>policy(root,undefined,probeMinimums(base,snapshot))
  const edit=(file,change)=>{
    const path=join(folder,file)
    const value=JSON.parse(readFileSync(path))
    change(value)
    writeFileSync(path,JSON.stringify(value,null,2)+'\n')
  }
  check()
  return {folder,edit,check}
}

const hostPath='../scripts/stability/decisions/thrown-null.json'
function relabelHost(section) {
  const rows=JSON.parse(readFileSync(new URL('changes/breaking-preview-3.json',import.meta.url)))
  const row=rows[2]
  row.class='C'
  row.changes_runtime_behaviour_of_accepted_programs=false
  row.decision_sections=[section]
  delete row.decision
  delete row.supersedes
  return row
}

test('a decision naming a C row requires E even without a ledger citation',t=>{
  const {folder,rows,ledger,check}=fixture(t)
  const row=relabelHost(62)
  rows('trial',row)
  const decision=JSON.parse(readFileSync(new URL('decisions/thrown-null.json',import.meta.url)))
  delete decision.supersedes
  writeFileSync(join(folder,'decisions/trial.json'),JSON.stringify({...decision,assessment:'trial.json#1',section:62}))
  ledger('## 62. Trial\n')
  assert.throws(check,/trial.json#1.*class E/)
  rows('trial',{...row,decision_sections:[]})
  assert.throws(check,/trial.json#1.*class E/)
})

test('a C row citing §61 inherits E with both flags false and no host link',t=>{
  const {folder,check}=preview(t)
  const ledger=join(folder,'../../lang/DECISIONS.md')
  writeFileSync(ledger,readFileSync(ledger,'utf8').replaceAll(hostPath,''))
  check()
  writeFileSync(join(folder,'changes/relabel.json'),JSON.stringify([relabelHost(61)]))
  assert.throws(check,/relabel.json#1.*class E/)
})

for (const [index,name,level] of [[1,'service-keys','D'],[2,'thrown-null','E']]) {
  test('class '+level+' correction for a row citing §61 must meet the E minimum',t=>{
    const {folder,edit,check}=preview(t)
    writeFileSync(join(folder,'changes/relabel.json'),JSON.stringify([relabelHost(61)]))
    const cover=row=>row.supersedes.push('relabel.json#1')
    edit('changes/breaking-preview-3.json',rows=>cover(rows[index]))
    edit('decisions/'+name+'.json',cover)
    if (level==='D') assert.throws(check,/breaking-preview-3.json#2.*relabel.json#1.*class E/)
    else check()
  })
}

test('a correction must also meet the highest class for its own sections',t=>{
  const {edit,check}=preview(t)
  edit('changes/breaking-preview-3.json',rows=>{rows[1].decision_sections=[61,60]})
  assert.throws(check,/breaking-preview-3.json#2.*class E/)
})

test('a section alone sets the minimum, including for direct corrections',t=>{
  const {rows,approve,check}=fixture(t)
  rows('new',breaking)
  approve(approved)
  rows('other',{...example,class:'C',decision_sections:[55]})
  check()
  rows('other',{...example,class:'C',decision_sections:[55,56]})
  assert.throws(check,/other.json#1.*§56.*class D/)
  const supersedes=['other.json#1']
  rows('new',{...breaking,supersedes})
  approve({...approved,supersedes})
  check()
})

test('all decisions sharing a section contribute even when only one is mentioned',t=>{
  const {folder,rows,ledger,approve,check}=fixture(t)
  rows('new',breaking)
  approve(approved)
  rows('other',{...example,class:'E',decision:'second',decision_sections:[56]})
  writeFileSync(join(folder,'decisions/second.json'),JSON.stringify({
    ...approved,assessment:'other.json#1',class:'E',isolation:'Separate pins'
  }))
  ledger('## 56. Change\nchange.json')
  assert.throws(check,/new.json#1.*§56.*class E/)
})

test('adding a history exemption cannot grandfather compatibility-markdown',t=>{
  const {edit,check}=preview(t)
  edit('changes/compatibility-markdown.json',([row])=>{
    delete row.decision_sections
    delete row.rejects_previously_accepted_programs
    delete row.changes_runtime_behaviour_of_accepted_programs
  })
  assert.throws(check,/decision_sections/)
  edit('history.json',history=>{history.legacy_sections={'compatibility-markdown.json#1':[]}})
  assert.throws(check,/history.json/)
})

test('throwNull still requires the original scheduler row after a coverage edit',t=>{
  const {edit,check}=preview(t)
  edit('changes/breaking-preview-3.json',rows=>delete rows[2].supersedes)
  edit('decisions/thrown-null.json',decision=>delete decision.supersedes)
  assert.throws(check,/m2-scheduler-defects.json#1 behaviour.throwNull requires at least class E/)
  edit('history.json',history=>{history.coverage['behaviour.throwNull']=['breaking-preview-3.json#3']})
  assert.throws(check,/history.json/)
})

test('a candidate observation cannot replace the old throwNull result',t=>{
  const {edit,check}=preview(t)
  edit('history.json',history=>{history.observations.behaviour.throwNull=['rejected','CrkDefect',{causeIsNull:true}]})
  assert.throws(check,/history.json/)
})

for (const [index,name,probe] of [
  [0,'hidden-records',/hiddenLiteral requires at least class D/],
  [1,'service-keys',/shortA requires at least class D/],
  [2,'thrown-null',/throwNull requires at least class E/]
]) {
  test('the preview requires the '+name+' decision',t=>{
    const {folder,check}=preview(t)
    rmSync(join(folder,'decisions',name+'.json'))
    assert.throws(check,/Missing or linked compatibility record/)
  })
  test('the probe catches a downgraded '+name+' correction with both flags false',t=>{
    const {edit,check}=preview(t)
    edit('changes/breaking-preview-3.json',rows=>{
      const row=rows[index]
      row.class='C'
      row.rejects_previously_accepted_programs=false
      row.changes_runtime_behaviour_of_accepted_programs=false
      delete row.supersedes
      delete row.decision
    })
    assert.throws(check,probe)
  })
}

test('unreferenced decisions also require a listed approver',t=>{
  const {rows,approve,check}=fixture(t)
  rows('new',example)
  approve({...approved,approved_by:'Approval pending'})
  assert.throws(check,/approved_by/)
})

const shadowed='[host][x]\n\n[x]: data:text/plain,test\n\n[x]: '+hostPath
const anchor=file=>'<div>\n<a href="'+file+'"\n>host</a>\n</div>'
for (const [name,text,corrected=false] of [
  ['shadowed definition',shadowed],
  ['shadowed definition with D correction',shadowed,true],
  ['multiline HTML',anchor(hostPath)],
  ['multiline HTML with missing file',anchor(hostPath.replace('thrown-null','missing'))],
  ['relative alias','[host](./'+hostPath+')'],
  ['relative alias with D correction','[host](./'+hostPath+')',true]
]) test('§62 relabel fails with '+name,t=>{
  const {folder,edit,check}=preview(t)
  const ledger=join(folder,'../../lang/DECISIONS.md')
  const source=readFileSync(ledger,'utf8')
  // Keep the fixture independent of later ledger additions, including M4.
  let section=62
  while (source.includes('\n## '+section+'. ')) section++
  writeFileSync(join(folder,'changes/relabel.json'),JSON.stringify([relabelHost(section)]))
  if (corrected) {
    const cover=row=>row.supersedes.push('relabel.json#1')
    edit('changes/breaking-preview-3.json',rows=>cover(rows[1]))
    edit('decisions/service-keys.json',cover)
  }
  writeFileSync(ledger,source+'\n## '+section+'. Trial\n'+text)
  assert.throws(check,name.includes('missing') ? /Missing .*missing\.json/ : /thrown-null\.json.*§61/)
})

const destination='../scripts/stability/decisions/change.json'
const github='https://github.com/CSTMR-AI/cork/blob/main/'+destination.slice(3)
test('raw decision references fail in an unrelated section regardless of spelling',t=>{
  const {rows,ledger,check,approve,root}=fixture(t)
  rows('new',breaking)
  approve(approved)
  const trial=link=>ledger('## 56. Change\n[valid]('+destination+')\n## 62. Trial\n'+link)
  for (const text of [
    './'+destination,join(root,'lang',destination),'file:'+destination,github,
    destination.replaceAll('/','\\'),destination.replaceAll('/','%2f'),
    destination.replace('..','%252e%252e'),destination+'?raw',destination+'#1',
    '[host](<./'+destination+'> "trial")','[host][ref]\n\n[ref]: ./'+destination,
    '<img src="'+destination+'">','![host]('+destination+')','<'+github+'>'
  ]) {
    trial(text)
    assert.throws(check,/change\.json.*§56/,text)
  }
})

test('check each raw occurrence, including in another decision’s own section',t=>{
  const {folder,rows,ledger,check,approve}=fixture(t)
  rows('new',breaking)
  approve(approved)
  rows('other',{...breaking,decision:'second',decision_sections:[57]})
  writeFileSync(join(folder,'decisions/second.json'),JSON.stringify({...approved,assessment:'other.json#1',section:57}))
  const valid='## 56. Privacy\n[ref]: '+destination+'\n## 57. Another\n[host][ref]\nsecond.json\n'
  ledger(valid)
  check()
  for (const text of [
    destination,'change.json','~~~md\nchange.json\n~~~','<!-- change.json -->','`change.json`',
    'cHaNgE.JsOn','ｃｈａｎｇｅ．ｊｓｏｎ','cha\u200bnge.json','cha\nnge.json',
    'data:text/plain,change%2Ejson','data:text/plain;base64,'+Buffer.from('change.json').toString('base64'),
    '%2563hange%252ejson','%63%68%61%6e%67%65%2e%6a%73%6f%6e',
    'ch&#x61;nge&period;json','%26%2399%3Bhange.json','change\\.json','ch\\u0061nge\\x2ejson',
    'decisions&sol;change.json','[ref]: data:text/plain,test\n[ref]: change.json'
  ]) {
    ledger(valid+text)
    assert.throws(check,/change\.json.*§56/,text)
  }
  ledger('change.json\n'+valid)
  assert.throws(check,/change\.json.*§56/)
  for (const text of ['decisions/missing.json','stability%2fdecisions%2fmissing.json','decisions\\missing.json',
    'decisions&sol;missing&period;json','decisions/../missing.json','decisions/missing','decisions/second.json.bak',
    'decisions//missing.json','decisions/second.json/missing.json','decisions/%20missing.json']) {
    ledger(valid+text)
    assert.throws(check,/Missing or linked/,text)
  }
})

test('reserve the directory as a path while allowing ordinary prose',t=>{
  const {rows,ledger,check}=fixture(t)
  rows('new',example)
  const prose='# Design decisions · draft 3\n## 55. Defaults\nThey make their own decisions.\n'
  ledger(prose)
  check()
  for (const text of ['stability/decisions','/decisions','decisions/','decisions%2Funknown.json',
    'decisions\\unknown.json','DECISIONS&sol;unknown.json','`decisions`','[records](decisions)',
    'data:text/plain,stability%252Fdecisions','[ref]: decisions','decisions directory',
    'deci%0Asions%2Fmissing.json','decisions&bsol;missing.json','stability／ｄｅｃｉｓｉｏｎｓ／none.json']) {
    ledger(prose+text)
    assert.throws(check,undefined,text)
  }
})

test('filesystem aliases cannot supply or hide decisions',t=>{
  const {root,folder,rows,approve,check,ledger}=fixture(t)
  rows('new',breaking)
  approve(approved)
  check()
  const file=join(folder,'decisions/change.json')
  const alias=join(root,'lang/alias.md')
  for (const [target,suffix] of [[file,''],[join(folder,'decisions'),'/change.json'],[join(folder,'decisions'),'/missing.json']]) {
    symlinkSync(target,alias)
    ledger('## 56. Change\n[valid]('+destination+')\n[alias](alias.md'+suffix+')')
    assert.throws(check)
    rmSync(alias)
  }
  linkSync(file,alias)
  assert.throws(check)
  rmSync(alias)
  const path=join(root,'lang/DECISIONS.md')
  renameSync(path,alias)
  symlinkSync(alias,path)
  assert.throws(check,/Missing or linked compatibility record lang\/DECISIONS.md/)
})

test('only canonical ledger headings identify sections',t=>{
  const {rows,ledger,check}=fixture(t)
  rows('new',{...example,decision_sections:[56]})
  for (const title of ['## 056. Trial','## ５６. Trial','## 56． Trial','## **56**. Trial','## &#53;6. Trial',
    '##  56. Trial','## 56 . Trial','## 56) Trial','## §56. Trial','## 5\u200b6. Trial','## 56\\. Trial',
    '56. Trial\n---','> ## 56. Trial','### 56. Trial','##56. Trial','## 9007199254740993. Trial']) {
    ledger('## 56. Earlier\n\n'+title)
    assert.throws(check,undefined,title)
  }
})

test('canonical identities and exact field types are required even on unused decisions',t=>{
  const {rows,approve,folder,check}=fixture(t)
  rows('new',breaking)
  approve(approved)
  check()
  const extra=join(folder,'decisions/extra.json')
  const invalid=['missing.json#1','new.json#2','New.json#1','new.json#01','new.JSON#1','new.json#１',
    'new.json#1 ','new.json#1\n','new.јson#1','néw.json#1','ne\u0301w.json#1',['new.json#1'],1,null]
  for (const bad of [...invalid.map(assessment=>({assessment})),...invalid.map(id=>({supersedes:[id]})),
    {supersedes:['new.json#1','new.json#1']},{section:999},{section:'56'},{section:[56]},
    {approved_by:[approved.approved_by]},{approved_by:approved.approved_by+' '},{approved_by:'Ｄ'+approved.approved_by.slice(1)},
    {class:['D']},{class:'Ｄ'},{class:'d'},{class:'D '}]) {
    writeFileSync(extra,JSON.stringify({...approved,...bad}))
    assert.throws(check,undefined,JSON.stringify(bad))
  }
  rmSync(extra)
  for (const bad of [...invalid.map(id=>({supersedes:[id]})),{class:['D']},{class:'C '},{decision:['change']},
    {decision:'Change'},{decision:'change '},{decision:'changе'},{decision_sections:['056']},
    {rejects_previously_accepted_programs:1},{decision_sectionѕ:[]}]) {
    rows('new',{...breaking,...bad})
    assert.throws(check,undefined,JSON.stringify(bad))
  }
})

test('record namespaces cannot hide entries behind filename variants',t=>{
  const {rows,approve,folder,check}=fixture(t)
  rows('new',breaking)
  approve(approved)
  for (const dir of ['changes','decisions']) for (const name of ['New.json','new.JSON','new.json ','new.json.',
    'new.json\n','ｎew.json','nеw.json','ne\u0301w.json','new.json.bak','.hidden.json','new#2.json','new%20.json']) {
    const file=join(folder,dir,name)
    writeFileSync(file,JSON.stringify(dir==='changes'?[example]:approved))
    assert.throws(check,undefined,name)
    rmSync(file)
  }
})

test('reject duplicate decoded keys and ambiguous numeric sections at the JSON boundary',t=>{
  const {rows,folder,approve,check}=fixture(t)
  rows('new',breaking)
  approve(approved)
  for (const [path,key] of [['changes/new.json','class'],['decisions/change.json','assessment']]) {
    const file=join(folder,path),source=readFileSync(file,'utf8')
    for (const name of [key,'\\u00'+key.charCodeAt(0).toString(16)+key.slice(1)]) {
      writeFileSync(file,source.replace('{','{"'+name+'":"ignored",'))
      assert.throws(check,/Duplicate/)
    }
    for (const number of ['56.0','56e0','56.000000000000000001']) {
      writeFileSync(file,source.replace('56',number))
      assert.throws(check)
    }
    writeFileSync(file,source)
  }
})

test('probe selectors, class minima and base commits cannot be coerced',t=>{
  const {root,rows}=fixture(t)
  rows('m2-scheduler-defects',example)
  for (const [probe,minimum] of [['behaviour.throwNull','A'],['behaviour.throwNull',['A']],['toString','D'],
    ['behaviour.throwNull ','E'],['Behaviour.throwNull','E'],[['behaviour.throwNull'],'A']])
    assert.throws(()=>reviewTree(root,{},undefined,[{probe,minimum}]))
  assert.throws(()=>reviewTree(root,{},['0'.repeat(40)]),/full base commit/)
})

test('the frozen contract and probe maps use exact own keys and compiler IDs',()=>{
  for (const bad of [base.compiler.toUpperCase(),[base.compiler],base.compiler+' ']) {
    const changed={...base,compiler:bad}
    assert.throws(()=>compare(changed,base))
    assert.throws(()=>probeMinimums(changed,base))
  }
  const changed=structuredClone(base)
  const diagnostics=changed.contracts.diagnostics
  changed.contracts.diagnostics=Object.create(diagnostics)
  assert.equal(compare(base,changed).ok,false)
  assert.throws(()=>probeMinimums(base,changed),/Missing probe/)
  for (const alias of ['Diagnostics','diagnostics ','behavіour']) {
    assert.throws(()=>compare({...base,contracts:{...base.contracts,[alias]:{}}},base))
  }
})

test('baselines share file protections and JSON key checks',t=>{
  const {folder,root}=fixture(t)
  const dir=join(folder,'baselines')
  mkdirSync(dir)
  for (const name of ['abc1234.JSON','Abc1234.json','abc1234.json ','abc1234.json.bak']) {
    writeFileSync(join(dir,name),'{}')
    assert.throws(()=>recordFiles(root,baseline))
    rmSync(join(dir,name))
  }
  const name='abc1234.json',file=join(dir,name)
  writeFileSync(file,'{"contracts":{"diagnostics":{},"diagnostics":{}}}')
  assert.throws(()=>readRecord(root,baseline,name),/Duplicate/)
  symlinkSync(file,join(dir,'1234567.json'))
  assert.throws(()=>recordFiles(root,baseline))
  const value={a:'"key":',b:[{a:'"b"'}]}
  assert.deepEqual(parseJSON(JSON.stringify(value)),value)
})

test('exact history bytes, legacy keys and target JSON must survive validation',t=>{
  const {folder,root,rows,check}=fixture(t)
  rows('new',example)
  const file=join(folder,'history.json')
  const original=readFileSync(file,'utf8')
  for (const alias of ['behaviour.throwNull ','behaviour.thrоwNull','Behaviour.throwNull']) {
    writeFileSync(file,original.replace('behaviour.throwNull',alias))
    assert.throws(check,/history.json/)
  }
  writeFileSync(file,original)
  const {commit,target}=gitHistory(root)
  const prior=join(folder,'changes/prior.json')
  writeFileSync(prior,JSON.stringify([legacy]).replace('{','{"class":"A",'))
  target(commit('ambiguous legacy class'))
  rows('prior',legacy)
  assert.throws(check,/Duplicate/)
})

test('record name and diff checks do not coerce input or accept shadow paths',t=>{
  const {root,folder,rows,check}=fixture(t)
  rows('new',example)
  for (const bad of ['New.json','new.json ','ｎew.json',['new.json']]) {
    assert.throws(()=>reviewRecords([example],root,bad))
  }
  for (const path of ['scripts/stability/Decisions','scripts/stability/сhanges','scripts/stability/history.JSON',
    'scripts/stability/Legacy-Manifest.json',
    'scripts/stability/approvers.json.','scripts/stability/baselines ','scripts/Stability/changes/row.json']) {
    assert.throws(()=>reviewDiff([path],[]),undefined,path)
  }
  mkdirSync(join(folder,'Decisions'))
  assert.throws(check)
})

test('normal document links remain independent of classification',t=>{
  const {rows,ledger,check}=fixture(t)
  rows('new',example)
  ledger('## 56. Change\n[spec](SPEC.md#part) [other](../docs/My%20Guide.md) [api](https://example.org/café)\n'+
    '[context](../docs/stability.md "decision")')
  check()
})

test('ambiguous target revisions and aliases in the guarded tree cannot supply history',t=>{
  const {root,rows}=fixture(t)
  const {commit,target}=gitHistory(root)
  rows('prior',legacy)
  const first=commit('prior')
  target(commit('next',first))
  assert.throws(()=>execFileSync(process.execPath,['--input-type=module','-e',
    `import {reviewTree} from '${new URL('./policy.mjs',import.meta.url)}'
      reviewTree(process.cwd(),{})`],{cwd:root,stdio:'pipe',env:{...process.env,GITHUB_BASE_REF:'develop~1'}}))
  for (const path of ['scripts/stability/changes/Row.json','scripts/stability/decisions/row.JSON',
    'scripts/stability/baselines/ABC1234.json','scripts/stability/changes/sub/row.json']) {
    assert.throws(()=>reviewDiff([path],[]),undefined,path)
  }
})

test('the frozen adapter and probe module must also be ordinary files',t=>{
  const {folder,root,rows,check}=fixture(t)
  rows('new',example)
  for (const name of ['Adapter.crk','probes.mjs']) {
    const file=join(folder,name)
    const source=join(root,name)
    writeFileSync(source,'fixture')
    symlinkSync(source,file)
    assert.throws(check,/compatibility record/)
    rmSync(file)
    linkSync(source,file)
    assert.throws(check,/compatibility record/)
    rmSync(file)
  }
})
