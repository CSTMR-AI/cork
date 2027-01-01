import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync,readFileSync,rmSync,writeFileSync,readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { cli } from '../compiler/cli.mjs'
import { Workspace } from '../editor/workspace.mjs'
import { session } from '../agent/server.mjs'
import { init } from '../project/init.mjs'
import { report } from './report.mjs'
import * as db from './store.mjs'

function fixture(t) {
  const dir=mkdtempSync(join(tmpdir(),'cork-feedback-'))
  const old={...process.env}
  process.env.CORK_FEEDBACK_HOME=join(dir,'private')
  delete process.env.CORK_FEEDBACK_SESSION
  t.after(()=>{
    for (const k of ['CORK_FEEDBACK_HOME','CORK_FEEDBACK_SESSION']) {
      if (old[k]===undefined) delete process.env[k]
      else process.env[k]=old[k]
    }
    rmSync(dir,{recursive:true,force:true})
  })
  return dir
}
async function run(...args) {
  const out=[],err=[]
  const status=await cli(args,{log:s=>out.push(s),error:s=>err.push(s)})
  return {status,out,err}
}
async function feedback(...args) {
  const r=await run('feedback',...args,'--json')
  assert.equal(r.status,0,JSON.stringify(r))
  return JSON.parse(r.out[0])
}
async function start(project) {
  process.env.CORK_FEEDBACK_SESSION=(await feedback('start',project,'task','--synthetic')).session
}

test('opt-in, output and artifact equivalence, diagnostic repair and independent behaviour',async t=>{
  const dir=fixture(t), file=join(dir,'secret.crk'), out=join(dir,'out')
  writeFileSync(file,'double(x) = x + x\n')
  const before=await run('check',file,'--suggest','--json')
  assert.deepEqual(readdirSync(dir),['secret.crk'])
  await start('p')
  assert.deepEqual(await run('check',file,'--suggest','--json'),before)
  const issue=JSON.parse(before.out[0]).diagnostics[0]
  assert.equal(issue.code,'MISSING_SIGNATURE')
  assert.match(issue.suggestion,/double : Int -> Int/)
  await run('check',file)
  writeFileSync(file,'double : Int -> Int\ndouble(x) = x + x\ntest "example" do\n  expect double(2) == 5\nend\n')
  assert.equal((await run('check',file)).status,0)
  assert.equal((await run('verify',file,'--fresh')).status,1)
  writeFileSync(file,readFileSync(file,'utf8').replace('== 5','== 4'))
  assert.equal((await run('verify',file,'--fresh','--json')).status,0)
  const build=()=>run('build',file,'--out',out)
  assert.equal((await build()).status,0)
  const artifacts=()=>readdirSync(out).map(f=>readFileSync(join(out,f),'utf8'))
  const saved=artifacts()
  const c=(await feedback('report')).cohorts[0]
  assert.deepEqual(c.transitions.map(x=>x.repeated),[['MISSING_SIGNATURE'],[],[]])
  assert.deepEqual(c.transitions.map(x=>x.offered),[['MISSING_SIGNATURE'],[],[]])
  assert.equal(c.transitions[2].verificationRecovered,true)
  assert.equal(c.reportedMet,0)
  await feedback('stop')
  await build()
  assert.deepEqual(artifacts(),saved)
  assert.equal(db.local().length,6)
  process.env.CORK_FEEDBACK_SESSION='../bad'
  assert.equal((await run('check',file)).status,0)
})

test('private fields stay local, archives are never live measurements, duplicate events count once',async t=>{
  const dir=fixture(t), md=join(dir,'CORK-FEEDBACK.md'), bundles=[]
  writeFileSync(md,'## Private narrative\nUNKNOWN_NAME')
  for (const p of ['a','b']) {
    await start(p)
    await run('feedback','record','docs','Private narrative')
    await feedback('import','markdown',md)
    await feedback('import','markdown',md)
    const path=join(dir,p)
    await feedback('export',path)
    assert.doesNotMatch(readFileSync(path,'utf8'),/Private narrative|CORK-FEEDBACK/)
    assert.match(JSON.stringify(await feedback('inspect')),/Private narrative/)
    bundles.push(db.read(path))
  }
  const result=report([...bundles,...bundles])
  assert.deepEqual(report(bundles.reverse()),result)
  const c=result.cohorts[0]
  assert.equal(c.frequency,4)
  assert.equal(c.findings[0].projects.length,2)
  assert.equal(c.diagnostics.length,0)
  bundles[0].events[0].path='private'
  assert.throws(()=>report(bundles))
  await feedback('delete',db.current().session)
  assert.throws(()=>db.current())
})

test('one MCP call, one LSP diagnostic publication and no phantom CLI compile',async t=>{
  const dir=fixture(t)
  const {root,main}=init(join(dir,'project'))
  await start('app')
  const answer=session(root)
  answer({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-11-25'}})
  answer({jsonrpc:'2.0',method:'notifications/initialized'})
  answer({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'crk_check',arguments:{}}})
  new Workspace(()=>{}).update('textDocument/didOpen',{textDocument:{uri:pathToFileURL(main).href,version:1,text:'bad() = 0'}})
  assert.deepEqual(db.local().map(r=>r.via).sort(),['lsp','mcp'])
  assert.equal((await feedback('report')).cohorts[0].attempts,1)
})

test('independent sessions, explicit retention, mixed cohorts and rejected unsafe inputs',async t=>{
  const dir=fixture(t)
  const first=db.start('p','t','a','high')
  await start('p')
  const second=db.current()
  await Promise.all(Array.from({length:10},()=>feedback('record','positive')))
  assert.equal(db.local().length,10)
  assert.equal((await run('feedback','record','other','contact private@example.com')).status,2)
  const synthetic=db.portable(db.local())
  process.env.CORK_FEEDBACK_SESSION=first.session
  assert.equal(db.local().length,0)
  await feedback('record','positive')
  const field=db.portable(db.local())
  assert.equal(report([field,synthetic]).cohorts.length,2)
  const collision=structuredClone(field)
  collision.events[0].at++
  assert.throws(()=>report([field,collision]),/Conflicting/)
  writeFileSync(join(dir,'private',first.session,'meta'),JSON.stringify({...first,expires:0}))
  assert.equal((await run('feedback','record','positive')).status,2)
  assert.equal(db.prune().deleted,1)
  assert.equal(db.current(second.session).active,true)
})

test('summary evidence preserves v1 inputs and separates two authored examples from four generated laws',async t=>{
  const dir=fixture(t), path=join(dir,'Action.crk')
  await start('controls')
  writeFileSync(path,`type Action do Save Drop end
test "one" do
  expect Save == Save
end
test "two" do
  expect Drop == Drop
end`.replace('Save Drop','Save\n  Drop'))
  const legacy=await run('verify',path,'--fresh','--json')
  assert.equal(legacy.status,0,legacy.out[0]?.slice(0,500))
  assert.ok(JSON.parse(legacy.out[0]).checks.every(c=>!Object.hasOwn(c,'origin')))
  const v1=db.portable(db.local())
  assert.equal(v1.schema,'cork.feedback/1')
  const detailed=await run('verify',path,'--fresh','--summary')
  assert.equal(detailed.status,0)
  assert.match(detailed.out.join('\n'),/example · 2 passed/)
  const combined=db.portable(db.local())
  assert.equal(combined.schema,'cork.feedback/2')
  const c=report([combined,v1]).cohorts[0]
  assert.equal(c.byOrigin.example.passed,2)
  assert.equal(c.byOrigin.derived.passed,4)
  assert.equal(c.unclassifiedVerificationRuns,1)
  assert.throws(()=>report([{...combined,schema:v1.schema}]))
})

test('card stays read-only even during an opt-in feedback session',async t=>{
  const dir=fixture(t)
  writeFileSync(join(dir,'App.crk'),'module App export ()')
  await start('cards')
  const sessionDir=join(process.env.CORK_FEEDBACK_HOME,process.env.CORK_FEEDBACK_SESSION)
  const before=readdirSync(sessionDir)
  assert.equal((await run('card',dir,'--json')).status,0)
  assert.deepEqual(readdirSync(sessionDir),before)
})
