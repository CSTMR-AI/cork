import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {mkdtempSync,readFileSync,rmSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {inbox,initInbox} from '../../lang/feedback/intake.mjs'
import {issue,listen,revoke} from './intake.mjs'

async function study(t) {
  const dir=mkdtempSync(join(tmpdir(),'synthetic-study-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  initInbox(dir,'owner')
  const file=join(dir,'key')
  const grant=issue(dir,file)
  assert.equal(statSync(file).mode&0o777,0o600)
  assert.throws(()=>issue(dir,file))
  const token=readFileSync(file,'utf8')
  issue(dir,file+'2')
  const other=readFileSync(file+'2','utf8')
  const server=listen(dir)
  await once(server,'listening')
  t.after(()=>new Promise(resolve=>server.close(resolve)))
  assert.equal(server.address().address,'127.0.0.1')
  const url='http://127.0.0.1:'+server.address().port+'/v1/contributions'
  const packet={schema:'cork.contribution/1',id:randomUUID(),synthetic:true,version:'0.1.0',complexity:'low',
    kind:'finding',data:{topic:'ordering',category:'diagnostic',impact:'low',confidence:'high',quality:'test'}}
  async function send(expected,method='POST',data=packet,key=token,type='application/json') {
    const headers={'content-type':type}
    if (key) headers.authorization='Bearer '+key
    const response=await fetch(url+(method==='POST'?'':'/'+packet.id),{method,headers,
      body:method==='POST'?(typeof data==='string'?data:JSON.stringify(data)):undefined})
    assert.equal(response.status,expected)
    assert.equal(response.headers.get('cache-control'),'no-store')
    return response.json()
  }
  return {dir,send,token,other,grant,packet}
}

test('loopback issuer scopes receipts, retries and withdrawals to one grant',async t=>{
  const {dir,send,other,grant,packet}=await study(t)
  const first=await send(201)
  assert.equal((await send(200)).receipt,first.receipt)
  assert.equal((await send(200,'GET')).receipt,first.receipt)
  await send(409,'POST',{...packet,complexity:'medium'})
  await send(409,'POST',packet,other)
  await send(404,'GET',packet,other)
  await send(404,'DELETE',packet,other)
  assert.equal((await send(200,'DELETE')).state,'withdrawn')
  await send(404,'GET')
  await send(409)
  revoke(dir,grant.id)
  await send(401)
  assert.equal(inbox(dir,s=>Object.keys(s.records).length),0)
})

test('no field traffic, extra fields, raw bodies, or expired credentials',async t=>{
  const {dir,send,token,packet}=await study(t)
  await send(401,'POST',packet,null)
  await send(401,'POST',packet,'0'.repeat(64))
  await send(415,'POST',packet,token,'text/plain')
  await send(413,'POST','x'.repeat(16385))
  await send(400,'POST','{')
  await send(422,'POST',{...packet,synthetic:false})
  await send(422,'POST',{...packet,comment:'discard-me'})
  inbox(dir,s=>{
    assert.deepEqual(s.records,{})
    for (const grant of Object.values(s.grants)) grant.expires=1
  })
  await send(401)
  const state=readFileSync(join(dir,'receiver.json'),'utf8')
  assert.ok(!state.includes('discard-me') && !state.includes(token))
})
