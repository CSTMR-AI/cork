import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { compare } from './contract.mjs'
import { policy,reviewDiff,reviewRecords } from './policy.mjs'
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
  const [row]=JSON.parse(readFileSync(new URL('changes/cycle-01.json',import.meta.url)))
  reviewRecords([row])
  for (const level of ['D','E','X']) assert.throws(()=>reviewRecords([{...row,class:level}]))
  assert.throws(()=>reviewRecords([{...row,migration:' '}]))
})

const [example]=JSON.parse(readFileSync(new URL('changes/cycle-01.json',import.meta.url)))
function fixture(t) {
  const root=mkdtempSync(join(tmpdir(),'cork-policy-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const folder=join(root,'scripts/stability')
  for (const dir of ['changes','decisions']) mkdirSync(join(folder,dir),{recursive:true})
  mkdirSync(join(root,'lang'))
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
  approved_by:'Test reviewer',approved_at:'2027-01-01T18:44+11:00'
}
const correction={...example,class:'D',decision:'change',supersedes:['old.json#1']}

test('approved corrections raise only named rows and preserve all other validation',t=>{
  const {rows,approve,check}=fixture(t)
  rows('old',{...example,impact:'See lang/DECISIONS.md §56.'},example)
  rows('new',correction)
  approve(approved)
  check()
  rows('old',example,{...example,impact:'Class D'})
  assert.throws(check,/old.json#2.*class D/)
  rows('old',{...example,impact:'class E'})
  assert.throws(check,/class E/)
  rows('old',{...example,migration:' '})
  assert.throws(check,/migration/)
  rows('old',example)
  for (const supersedes of [['missing.json#1'],['old.json#2'],['new.json#1'],['old.json#1','old.json#1'],[]]) {
    rows('new',{...correction,supersedes})
    assert.throws(check,/supersed/i)
  }
  rows('new',{...example,supersedes:['old.json#1']})
  assert.throws(check)
})

test('D and E need a matching, scoped approval and complete migration details',t=>{
  const {rows,approve,check,folder}=fixture(t)
  for (const level of ['D','E']) {
    const row={...example,class:level}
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

test('a different ledger entry or a detached approval cannot cover a break',t=>{
  const {rows,ledger,check,approve}=fixture(t)
  rows('old',{...example,impact:'See decision 55.'})
  rows('new',correction)
  approve(approved)
  const link='[approval](../scripts/stability/decisions/change.json)'
  ledger('## 55. Earlier\nClass D\n## 56. Privacy\nClass D\n'+link)
  assert.throws(check,/old.json#1.*class D/)
  ledger('## 55. Earlier\nNo change\n## 56. Privacy\nClass D')
  assert.throws(check,/decision change/)
  ledger('## 55. Earlier\nNo change\n## 56. Privacy\nClass D/E\n'+link)
  assert.throws(check,/class E/)
})

test('class declarations in any field or the linked entry raise the floor',t=>{
  const {rows,check,ledger}=fixture(t)
  for (const field of ['impact','migration','evidence','rollback','regression']) {
    for (const text of ['separate class D migration','**Class**: **E**','not class D, but class E',
      'class: "D"','class C or D','class C/D','classification: E','lang/DECISIONS.md §56','See decision 56.',
      '§56 of lang/DECISIONS.md','lang/DECISIONS.md section 56','[details](../lang/DECISIONS.md#56-privacy)']) {
      rows('old',{...example,[field]:text})
      assert.throws(check,/old.json#1.*class [DE]/,text)
    }
  }
  rows('old',{...example,class:'A',impact:'Class B'})
  assert.throws(check,/class B/)
  rows('old',{...example,impact:'See lang/DECISIONS.md §99'})
  assert.throws(check,/99/)
  for (const text of ['not class D','not a class E change','class D does not apply','not class D or E','Neither class D nor class E','No class E change','Class C, not a class D change',
    'Class C. See decision 55.','Class Datalink','[safe](lang/DECISIONS.md#55-earlier)']) {
    rows('old',{...example,impact:text})
    check()
  }
  ledger('## 55. Earlier\nThis is not class D.\n## 56. Later\nClass E')
  check()
  ledger('## 55. Earlier\nThis is class D.')
  assert.throws(check,/class D/)
})

test('decisions and probe inputs are also append-only',()=>{
  for (const path of ['decisions/change.json','probes.mjs'])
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
