import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync,mkdtempSync,readFileSync,renameSync,rmSync,symlinkSync,writeFileSync } from 'node:fs'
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
  const temp=mkdtempSync(join(tmpdir(),'cork-policy-'))
  const root=join(temp,'repo')
  t.after(()=>rmSync(temp,{recursive:true,force:true}))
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
  approve({...approved,supersedes:correction.supersedes})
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
    approve({...approved,supersedes})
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
  approve({...approved,supersedes:correction.supersedes})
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

for (const impact of [
  "Class: 'E'",'Class (E)','Class is now E.',
  'This change is classified as D because it breaks accepted programs.',
  'This change is class C, E and therefore incompatible.',
  '**Classification** is now **(“E”)**','Class C, B, and **D**','Class C / (D) / E',
  'Not classified as D, but classified as E.','**Class**(E)','Class: now D',
  'Not class D, class E.','Class C, **D** and E.'
]) test('reject understated declaration: '+impact,()=>{
  assert.throws(()=>reviewRecords([{...example,impact}]),/declares class [DE]/)
})

test('apply the same declaration rules inside the referenced decision',t=>{
  const {ledger,rows,check}=fixture(t)
  ledger('## 55. Earlier\nThis is classified as D.')
  rows('old',{...example,impact:'See decision 55.'})
  assert.throws(check,/declares class D in §55/)
})

test('negations, unrelated words and separate sentences do not raise the class',()=>{
  for (const impact of ['not class D','no class E','neither class D nor E','not classified as D',
    'Class is not E','not **class (D)** or E','Class D is not applicable','The class is now documented.',
    'Not classified as class D','Neither class D nor class E','See SPEC.md §61.',
    'Class C. E is a type parameter.','The classification of a D value','A class definition in D.js']) {
    reviewRecords([{...example,impact}])
  }
})

for (const impact of [
  'Class E (does not apply to pinned builds). This changes the result of integer division.',
  'Class E does not apply to pinned builds.',
  'This change is reclassified as E.', 'Reclassification is now E.',
  'Class: [E](../../../docs/stability.md#change-classes).',
  'Class E (does not apply).', 'Class: ![E][ref]', 'Class C\n- E.',
  'Class: ![**E**](badge.svg).', 'Class: [`E`][level].\n\n[level]: docs/stability.md',
  '[**Class**](guide) ([E](guide)).', 'Classes C through E.', 'Class C nor E.'
]) test('read the affirmative class in '+impact,()=>{
  assert.throws(()=>reviewRecords([{...example,impact}]),/declares class E/)
})

for (const impact of ['Class C, e.g. a compiler optimization.', 'Class C, i.e. a compatible change.',
  'Class C, with D as a type parameter.', 'No reclassification as E.', 'not reclassified as E']) {
  test('allow ordinary prose: '+impact,()=>reviewRecords([{...example,impact}]))
}

for (const impact of ['Class D & E.', 'Class D - E.', 'Class D; E.', 'Class D to E.',
  'Class D E.', 'Class D, E.', 'Class D — E.', 'Class D, & E.']) {
  test('a correction needs approval for every declared class: '+impact,t=>{
    const {rows,approve,check}=fixture(t)
    rows('old',example)
    rows('new',{...correction,impact})
    approve({...approved,supersedes:correction.supersedes})
    assert.throws(check,/new.json#1 declares class E/)
  })
}

test('an approved correction cannot hide a second class in a subheading',t=>{
  const {rows,approve,check,ledger}=fixture(t)
  rows('old',example)
  rows('new',correction)
  approve({...approved,supersedes:correction.supersedes})
  ledger('## 56. Change\n### Impact (class D & E)\n[approval](../scripts/stability/decisions/change.json)')
  assert.throws(check,/new.json#1 declares class E in §56/)
})

for (const reference of ['decision 56.3', 'lang/DECISIONS.md §56.3', 'decisions 55 and 56.3',
  '[impact](lang/DECISIONS.md#56.3)', '[decision 56.3](details)']) {
  test('read the entire parent entry for '+reference,t=>{
    const {rows,check,ledger}=fixture(t)
    ledger('## 55. Earlier\nUnchanged\n## 56. Change\n### Impact (class E)')
    rows('old',{...example,impact:'See '+reference+'.'})
    assert.throws(check,/declares class E in §56/)
  })
}

for (const body of ['~~~md\n## Example\n~~~', '```md\n## Example\n```',
  '~~~~ other info\n~~~\n## 63. Example\n~~~~~', '    ## 63. Example']) {
  test('code cannot end a decision: '+JSON.stringify(body),t=>{
    const {rows,check,ledger}=fixture(t)
    ledger('## 62. Integer division\n\n'+body+'\n\nClass E. Division now rounds to nearest.')
    rows('old',{...example,impact:'See lang/DECISIONS.md §62.'})
    assert.throws(check,/declares class E in §62/)
  })
}

test('read declarations inside fences without treating examples as duplicate entries',t=>{
  const {rows,check,ledger}=fixture(t)
  ledger('## 62. Integer division\n~~~md\n## 62. Example\nClass: [E](guide)\n~~~')
  rows('old',{...example,impact:'See decision 62.'})
  assert.throws(check,/declares class E in §62/)
})

for (const impact of ['See decision 55 and lang/DECISIONS.md#unknown.',
  'See lang/DECISIONS.md section 55 and section unknown.', 'See lang/DECISIONS.md §§55–unknown.',
  'See [earlier](lang/DECISIONS.md#55) and [more](lang/DECISIONS.md#unknown).']) {
  test('reject an unresolved ledger reference even after a valid one: '+impact,t=>{
    const {rows,check}=fixture(t)
    rows('old',{...example,impact})
    assert.throws(check,/Expected numbered/)
  })
}

for (const reference of ['lang/DECISIONS.md §§55, 61','lang/DECISIONS.md §§55 and 61',
  'lang/DECISIONS.md section 55 and section 61','lang/DECISIONS.md §§55, 57, & 61',
  'lang/DECISIONS.md §§55; 61','lang/DECISIONS.md sections 55 through section 62',
  'decisions 55 through decision 62', '[earlier](lang/DECISIONS.md#55-earlier) and 61',
  '[decision 55](lang/DECISIONS.md#61-later)', '[decision 61](lang/DECISIONS.md#55-earlier)',
  '[start](lang/DECISIONS.md#55-earlier)–[end](lang/DECISIONS.md#62-later)',
  'lang/DECISIONS.md §§55–61','decisions 55 and 61','decisions 55, 56, and 61',
  '§§55–62 of lang/DECISIONS.md','decisions 55-62','§§55, 61','§§55 and 61','§§55–61']) {
  test('check every decision in '+reference,t=>{
    const {ledger,rows,check}=fixture(t)
    ledger(Array.from({length:8},(_,i)=>'## '+(55+i)+'. Entry\n'+(i===6?'Class E':'Unchanged')).join('\n'))
    rows('old',{...example,impact:'See '+reference+'.'})
    assert.throws(check,/declares class E in §61/)
  })
}

test('a named ledger fragment can identify a compatible decision',t=>{
  const {rows,check}=fixture(t)
  for (const impact of ['See lang/DECISIONS.md#55-earlier.',
    'See [lang/DECISIONS.md](lang/DECISIONS.md#55-earlier).','See [§55](lang/DECISIONS.md).']) {
    rows('old',{...example,impact})
    check()
  }
})

test('an example link inside a fence cannot establish approval',t=>{
  const {rows,check,approve,ledger}=fixture(t)
  rows('new',{...example,class:'D',decision:'change'})
  approve(approved)
  ledger('## 56. Change (class D)\n~~~md\n[approval](../scripts/stability/decisions/change.json)\n~~~')
  assert.throws(check,/does not match decision/)
})

test('do not skip missing sections inside a range',t=>{
  const {ledger,rows,check}=fixture(t)
  ledger('## 55. Earlier\nUnchanged\n## 57. Later\nUnchanged')
  for (const impact of ['See decisions 55–57.', 'See decisions 55–9007199254740991.']) {
    rows('old',{...example,impact})
    assert.throws(check,/Missing .*§56/)
  }
})

test('the host defect correction cannot cover a later integer division change',t=>{
  const {ledger,rows,approve,check}=fixture(t)
  ledger('## 61. Host defects (class E)\n[approval](../scripts/stability/decisions/change.json)')
  const file='breaking-preview-3.json'
  const prior='m2-scheduler-defects.json#1'
  rows('m2-scheduler-defects',example)
  rows('breaking-preview-3',example,example,
    {...example,class:'E',decision:'change',supersedes:[prior,file+'#5']},example,
    {...example,impact:'Class E. Integer division now rounds to nearest.'})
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
  rows('other',{...example,impact:'Class D'})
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

for (const path of ['decisions','changes','decisions/change.json','changes/new.json','..','decisions/unused.json']) {
  test('reject linked compatibility paths: '+path,t=>{
    const {root,folder,rows,approve,check}=fixture(t)
    rows('new',{...example,class:'D',decision:'change'})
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

for (const bad of [{approved_by:'\u200b'},{approved_by:'\u2800'},{approved_at:'2027-02-29T18:44+11:00'}]) {
  test('reject invalid '+Object.keys(bad)[0],t=>{
    const {rows,approve,check}=fixture(t)
    rows('new',{...example,class:'D',decision:'change'})
    approve({...approved,approved_at:'2028-02-29T00:01+11:00'})
    check()
    approve({...approved,...bad})
    assert.throws(check,/approved_/)
  })
}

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
