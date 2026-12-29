import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,renameSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {client,sync} from './client.mjs'
import {initInbox,inbox,dashboard,day,transaction} from './intake.mjs'
import {exchange} from './exchange.mjs'
import * as db from './store.mjs'

const yes=()=>{}
function setup(t) {
  const dir=mkdtempSync(join(tmpdir(),'exchange-'))
  const prev={...process.env}
  process.env.CORK_FEEDBACK_HOME=join(dir,'private')
  t.after(()=>{
    for (const k of ['CORK_FEEDBACK_HOME','CORK_FEEDBACK_SESSION']) {
      if (prev[k]===undefined) delete process.env[k]
      else process.env[k]=prev[k]
    }
    rmSync(dir,{recursive:true,force:true})
  })
  const dest=join(dir,'inbox')
  mkdirSync(dest,{mode:0o700})
  initInbox(dest,'owner')
  return dest
}
function start(name='one',synthetic=true) {
  const meta=db.start(name,'task','agent','medium',90,synthetic)
  process.env.CORK_FEEDBACK_SESSION=meta.session
  return db.save({kind:'reported',finding:{category:'tooling',observed:'local text only'}})
}
test('consent is separate from collection, manual review requires a positive confirmation',t=>{
  const dir=setup(t)
  const finding=start()
  assert.throws(()=>client(['submit'],yes))
  assert.throws(()=>client(['connect',dir],()=>{throw Error('Cancelled')}))
  assert.deepEqual(client(['connection']),{mode:'off'})
  client(['connect',dir],yes)
  assert.throws(()=>client(['preview']))
  db.stop()
  assert.equal(client(['preview']).project,undefined)
  assert.deepEqual(sync().results,[])
  assert.throws(()=>client(['review',finding,'selection'],()=>{throw Error('Cancelled')}))
  assert.equal(client(['history']).length,0)
  const preview=client(['preview'])
  assert.deepEqual(client(['preview']),preview)
  const stats=client(['submit'],yes)
  assert.equal(stats.id,preview.id)
  assert.equal(client(['submit'],yes).receipt,stats.receipt)
  const detail=client(['review',finding,'selection'],yes)
  assert.equal(client(['receipt',detail.id]).outcomes.length,1)
  assert(!readFileSync(join(dir,'receiver.json'),'utf8').includes('local text only'))
  client(['disable'])
  assert.throws(()=>client(['submit'],yes))
  for (const {id} of [stats,detail]) assert.equal(client(['withdraw',id]).state,'withdrawn')
  assert.equal(inbox(dir,dashboard).cohorts.length,0)
})
test('scheduled pass handles closed opt-ins only and retries after disconnection',async t=>{
  const dir=setup(t)
  start();db.stop()
  start();client(['connect',dir,'linked'],yes)
  client(['enable','automatic'],yes)
  assert.deepEqual(sync().results,[])
  db.stop()
  start('unrelated');db.stop()
  start('one',false);db.stop()
  renameSync(dir,dir+'-offline')
  const [queued]=sync().results
  assert.equal(queued.state,'pending')
  assert.equal(client(['pending']).length,1)
  assert.equal(sync().results.length,0)
  renameSync(dir+'-offline',dir)
  assert.equal(sync(Date.now()+3000).results[0].id,queued.id)
  assert.equal(sync().results.length,0)
  await new Promise(resolve=>setTimeout(resolve,10))
  start();db.stop()
  delete process.env.CORK_FEEDBACK_SESSION
  assert.equal(sync().results.length,1)
  const [group]=inbox(dir,dashboard).cohorts
  assert.deepEqual([group.linkedProjects,group.sessions],[1,2])
  client(['disable','all'])
  start();db.stop()
  assert.equal(sync().results.length,0)
})
test('changed consent, inbox replacement, retention and purge fail closed',t=>{
  const dir=setup(t)
  start();client(['connect',dir],yes);client(['enable','automatic'],yes);db.stop()
  transaction(db.root(),'contributor',s=>{Object.values(s.policies)[0].policy='old'})
  assert.deepEqual(sync().issues,['consent required'])
  client(['disable']);client(['connect',dir],yes)
  renameSync(dir,dir+'-other')
  mkdirSync(dir,{mode:0o700});initInbox(dir,'owner')
  const pending=client(['submit'],yes)
  assert.equal(pending.state,'pending')
  assert.equal(inbox(dir,dashboard).cohorts.length,0)
  assert.deepEqual(client(['pending'],yes,Date.now()+8*day),[])
  assert.equal(client(['history'])[0].state,'expired')
  start();db.stop()
  client(['submit'],yes)
  assert.equal(client(['purge']).purged,1)
  assert.equal(client(['pending']).length,0)
})
test('contribution files must stay outside the working tree',t=>{
  const dir=setup(t)
  writeFileSync(join(dir,'.git'),'gitdir: elsewhere')
  assert.throws(()=>exchange(['inbox','report',dir]),/outside Git/)
})
test('a late withdrawal cancels retries, removes delivered evidence when reconnected',t=>{
  const dir=setup(t)
  start()
  client(['connect',dir],yes)
  db.stop()
  const item=client(['submit'],yes)
  renameSync(dir,dir+'-offline')
  assert.equal(client(['withdraw',item.id]).state,'withdrawal-pending')
  renameSync(dir+'-offline',dir)
  assert.equal(client(['retry',item.id]).state,'withdrawal-pending')
  assert.equal(client(['withdraw',item.id]).state,'withdrawn')
  assert.equal(inbox(dir,dashboard).cohorts.length,0)
})
test('review confirmations and stopped session snapshots are independent of automatic delivery',t=>{
  const dir=setup(t)
  const finding=start()
  client(['connect',dir],yes)
  client(['enable','automatic'],yes)
  db.stop()
  renameSync(dir,dir+'-offline')
  const item=client(['review',finding,'timing'],yes)
  renameSync(dir+'-offline',dir)
  assert.equal(sync(Date.now()+3000).results.length,1)
  assert.equal(client(['pending'])[0].id,item.id)
  assert.equal(client(['retry',item.id]).state,'accepted')
  assert.equal(inbox(dir,dashboard).cohorts[0].sessions,1)
})
