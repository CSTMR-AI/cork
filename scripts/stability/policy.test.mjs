import test from 'node:test'
import assert from 'node:assert/strict'
import { copyFileSync,cpSync,mkdirSync,mkdtempSync,readFileSync,renameSync,rmSync,symlinkSync,writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import history from './history.json' with {type:'json'}
import { compare,probeMinimums as minimums } from './contract.mjs'
import { policy,reviewDiff,reviewRecords } from './policy.mjs'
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
test('history is append-only and compatible releases need evidence and migration notes',()=>{
  const record='scripts/stability/changes/addition.json'
  reviewDiff([record],['lang/verify/cli.mjs'])
  assert.throws(()=>reviewDiff([],['lang/compiler/cli.mjs']))
  assert.throws(()=>reviewDiff([],['site/home.mjs']))
  assert.throws(()=>reviewDiff([record],['scripts/stability/baselines/ce0e59f.json']))
  assert.throws(()=>reviewDiff([], [record]))
  const row=example
  reviewRecords([row])
  for (const level of ['D','E','X']) assert.throws(()=>reviewRecords([{...row,class:level}]))
  assert.throws(()=>reviewRecords([{...row,migration:' '}]))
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
  const link='[approval](../scripts/stability/decisions/change.json)'
  ledger('## 55. Earlier\nNo change.\n## 56. Privacy\n### Impact (class D)\n'+link+'\n## 57. Later\nClass E\n'+link)
  const rows=(name,...rows)=>writeFileSync(join(folder,'changes',name+'.json'),JSON.stringify(rows))
  const approve=data=>writeFileSync(join(folder,'decisions/change.json'),JSON.stringify(data))
  return {root,folder,ledger,rows,approve,check:()=>policy(root)}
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

test('only the frozen rows may omit structured impact fields',()=>{
  assert.throws(()=>reviewRecords([legacy],process.cwd(),'cycle-01.json'),/decision_sections/)
  for (const key of ['decision_sections','rejects_previously_accepted_programs','changes_runtime_behaviour_of_accepted_programs']) {
    const row={...example}
    delete row[key]
    assert.throws(()=>reviewRecords([row]),new RegExp(key))
    assert.throws(()=>reviewRecords([{...example,[key]:'false'}]),new RegExp(key))
  }
  for (const decision_sections of [[0],[-1],[1.5],['55'],[55,55]]) {
    assert.throws(()=>reviewRecords([{...example,decision_sections}]),/decision_sections/)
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

test('check numbered entries and approval links independently of their wording',t=>{
  const {rows,ledger,check,approve}=fixture(t)
  const link='[approval](../scripts/stability/decisions/change.json)'
  rows('new',breaking)
  approve(approved)
  ledger('## 56. Change\n~~~md\n## 56. Example\n~~~\n### Class E\n'+link)
  check()
  ledger('## 56. Change\n'+link+'\n## 56. Other')
  assert.throws(check,/Duplicate decision §56/)
  rows('new',example)
  assert.throws(check,/Duplicate decision §56/)
  ledger('## 55. Earlier\n'+link+'\n## 56. Change\n~~~md\n'+link+'\n~~~')
  rows('new',breaking)
  assert.throws(check,/does not match decision/)
  ledger('## 55. Earlier\n'+link+'\n## 56. Change\n'+link)
  rows('new',{...breaking,decision_sections:[55]})
  assert.throws(check,/does not match decision/)
  rows('new',{...example,decision_sections:[55,56,99]})
  assert.throws(check,/Missing .*§99/)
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
  const check=(probe,minimum)=>policy(root,undefined,[{probe,minimum}])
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
  const check=()=>policy(root,undefined,[{probe:'behaviour.shortA',minimum:'D'}])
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
  for (const path of ['decisions/change.json','probes.mjs','history.json','approvers.json'])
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
    git('add','scripts/stability/changes')
    const sha=git('commit-tree',git('write-tree'),'-m',message,...parents.flatMap(p=>['-p',p]))
    git('update-ref','HEAD',sha)
    return sha
  }
  return {commit,target}
}

test('only unchanged unstructured rows from the Git base get defaults',t=>{
  const {root,rows}=fixture(t)
  const {commit}=gitHistory(root)
  rows('prior',legacy,example)
  const sha=commit('prior assessments')
  const check=()=>policy(root,sha)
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
    const check=()=>policy(root,mode==='stale --base'?stale:undefined)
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
    const check=()=>policy(root,mode==='stale --base'?stale:undefined)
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
  assert.throws(()=>policy(root,stale),/Protected history changed/)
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
    `import {policy} from '${new URL('./policy.mjs',import.meta.url)}'
      policy(process.cwd(),'${stale}')
      policy(process.cwd())`],{cwd:root,stdio:'pipe',env:{...process.env,
      GITHUB_EVENT_NAME:'pull_request',GITHUB_REF:'refs/pull/29/merge',GITHUB_SHA:merge}})
  run()
  rows('new',legacy)
  assert.throws(run,/decision_sections/)
})

test('an archive without target history cannot attest unstructured rows',t=>{
  const {rows,check}=fixture(t)
  rows('prior',example)
  check()
  rows('prior',legacy)
  assert.throws(check,/decision_sections/)
})

function preview(t) {
  const {root,folder}=fixture(t)
  for (const dir of ['changes','decisions']) cpSync(new URL(dir,import.meta.url),join(folder,dir),{recursive:true})
  copyFileSync(new URL('../../lang/DECISIONS.md',import.meta.url),join(root,'lang/DECISIONS.md'))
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
  ledger('## 62. Trial\n[Trial](../scripts/stability/decisions/trial.json)\n')
  assert.throws(check,/trial.json#1.*class E/)
  rows('trial',{...row,decision_sections:[]})
  assert.throws(check,/trial.json#1.*class E/)
})

test('a C row citing §61 inherits the linked host decision even with both flags false',t=>{
  const {folder,check}=preview(t)
  writeFileSync(join(folder,'changes/relabel.json'),JSON.stringify([relabelHost(61)]))
  assert.throws(check,/relabel.json#1.*class E/)
})

for (const [index,name,level] of [[1,'service-keys','D'],[2,'thrown-null','E']]) {
  test('class '+level+' correction for a row citing §61 must meet the linked E minimum',t=>{
    const {folder,edit,check}=preview(t)
    writeFileSync(join(folder,'changes/relabel.json'),JSON.stringify([relabelHost(61)]))
    const cover=row=>row.supersedes.push('relabel.json#1')
    edit('changes/breaking-preview-3.json',rows=>cover(rows[index]))
    edit('decisions/'+name+'.json',cover)
    if (level==='D') assert.throws(check,/breaking-preview-3.json#2.*relabel.json#1.*class E/)
    else check()
  })
}

test('a correction must also meet the highest class linked from its own sections',t=>{
  const {edit,check}=preview(t)
  edit('changes/breaking-preview-3.json',rows=>{rows[1].decision_sections=[61,60]})
  assert.throws(check,/breaking-preview-3.json#2.*class E/)
})

test('only actual links in cited sections set a minimum, even outside the approval section',t=>{
  const {rows,ledger,approve,check}=fixture(t)
  const link='[context](../scripts/stability/decisions/change.json)'
  approve(approved)
  rows('new',breaking)
  rows('other',{...example,class:'B',decision_sections:[55]})
  ledger('## 55. Context\n~~~md\n'+link+'\n~~~\n## 56. Change\n'+link)
  check()
  ledger('## 55. Context\n'+link+'\n## 56. Change\n'+link)
  assert.throws(check,/other.json#1.*class D/)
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
