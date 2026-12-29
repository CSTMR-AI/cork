import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync,readFileSync,writeFileSync,rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { check } from '../checker/check.mjs'
import { build } from '../compiler/build.mjs'
import { verify } from './runner.mjs'
import { cli } from '../compiler/cli.mjs'

function fixture(t,name,source) {
  const dir=mkdtempSync(join(tmpdir(),'cork-compat-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const path=join(dir,name+'.crk')
  writeFileSync(path,source)
  return path
}
const quick={cases:10,draws:100}
test('closed commands reject spelling errors and incomplete host dispatch',async t=>{
  const text=`choose : Bool -> Text
choose(true) = "Dipatch"
choose(false) = "Hold"
test "hold" do
  expect choose(false) == "Hold"
end`
  const weak=fixture(t,'Weak',text)
  assert.ok((await verify(weak,quick)).ok)
  writeFileSync(weak,text+'\ntest "send" do\n  expect choose(true) == "Dispatch"\nend')
  const strong=await verify(weak,quick)
  assert.equal(strong.checks.find(c=>c.name==='send').status,'Failed')
  const typed=`module Command export (Action(..), choose)
type Action do
  Dispatch
  Hold
end
choose : Bool -> Action
choose(true) = Dispatch
choose(false) = Hold`
  const file=fixture(t,'Command',typed)
  assert.throws(()=>check(typed.replace('= Dispatch','= Dipatch'),{filename:file}),/unknown name Dipatch/)
  const {Action,choose}=await import(pathToFileURL(build(file).path))
  assert.throws(()=>Action.match(choose(true),{Dispatch:()=>1}),/Hold/)
  assert.equal(Action.match(choose(true),{Dispatch:()=>1,Hold:()=>0}),1)
})

test('opaque IDs catch a swap that plain text admits',()=>{
  check('link : (Text, Text) -> Text\nlink(a, b) = a <> b\ncall : (Text, Text) -> Text\ncall(a, b) = link(b, a)')
  const typed=`opaque type CustomerId do CustomerId(Text) end
opaque type EventId do EventId(Text) end
link : (CustomerId, EventId) -> Text
link(CustomerId(a), EventId(b)) = a <> b
call : (CustomerId, EventId) -> Text
call(a, b) = link(a, b)`
  check(typed)
  assert.throws(()=>check(typed.replace('= link(a, b)','= link(b, a)')),/expected CustomerId, found EventId/)
})

test('ordered delivery, delayed withdrawal, competing claims and uncertain writes kill seeded faults',async t=>{
  const original=readFileSync(new URL('../examples/Delivery.crk',import.meta.url),'utf8')
  const file=fixture(t,'Delivery',original)
  const result=await verify(file,quick)
  assert.equal(result.ok,true)
  assert.equal(result.checks.filter(c=>c.origin==='example').length,5)
  assert.equal(result.checks.filter(c=>c.origin==='library').length,2)
  const write='state.put(append(state.get(), Journal))'
  for (const [before,after,title] of [
    [write,'()','only one'],
    [write,write+'\n    '+write,'only one'],
    ['Store.observe(Sent)','Store.observe(Sent)\n  Store.observe(Sent)','only one'],
    ['if Store.write(fault) then do\n  Store.observe(Sent)', 'if early(fault) then do\n  ()','only one'],
    ['if Store.allowed()','if true','withdrawal'],
    ['if any(state.get(), is_claim)','if false','only one'],
    ['then Reconcile else NotWritten','then NotWritten else Reconcile','lost reply'],
    ['Store.observe(Released)','()','withdrawal']
  ]) {
    const helper=after.includes('early(')?`
early : Fault -> Bool needs Store
early(fault) = do
  Store.observe(Sent)
  Store.write(fault)
end
`:''
    writeFileSync(file,original.replace(before,after)+helper)
    const fault=await verify(file,quick)
    assert.equal(fault.ok,false,after)
    assert.equal(fault.checks.find(c=>c.name.startsWith(title)).status,'Failed',after)
  }
  const lines=[]
  assert.equal(await cli(['verify',file,'--fresh','--summary'],{log:s=>lines.push(s),error:assert.fail}),1)
  assert.match(lines[0],/^Failed/)
  assert.ok(lines.some(s=>s.includes('branch coverage unassessed')))
})

test('set of text pairs explains ordering and an equality-only alternative checks',async t=>{
  const source=`module Keys export ()
import Set
test "keys" do
  expect Set.size(Set.from_list([("ink", "pen")])) == 1
end`
  const file=fixture(t,'Keys',source)
  let result
  const run=()=>cli(['check',file,'--suggest','--json'],{log:s=>result=JSON.parse(s),error:assert.fail})
  assert.equal(await run(),1)
  const [issue]=result.diagnostics
  assert.equal(issue.code,'MISSING_PAIR_ORDER')
  assert.match(issue.message,/Ord\(Pair\(Text, Text\)\).*ordering/)
  assert.match(issue.suggestion,/unique/)
  writeFileSync(file,source.replace('Set.size(Set.from_list','length(unique'))
  assert.equal(await run(),0,JSON.stringify(result))
})
