import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {getCACertificates,setDefaultCACertificates} from 'node:tls'
import {once} from 'node:events'
import {execFileSync} from 'node:child_process'
import {createServer} from 'node:https'
import {request} from 'node:http'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {serve,setup,verify} from './service.mjs'
import {exercise,fixture} from './team.mjs'

test('three slots, HTTPS, private receipts, retries, withdrawals and revocation',async t=>{
  // This rehearsal uses only ephemeral credentials and a disposable local trust root.
  const dir=mkdtempSync(join(tmpdir(),'pilot-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const path=name=>join(dir,name)
  setup(dir)
  const keys=['1','2','3'].map(slot=>readFileSync(path('slot-'+slot),'utf8'))
  setup(dir)
  const server=serve(dir,0)
  await once(server,'listening')
  t.after(()=>server.close())
  const port=server.address().port
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1',
    '-keyout',path('key'),'-out',path('cert'),'-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1'],{stdio:'ignore'})
  const proxy=createServer({key:readFileSync(path('key')),cert:readFileSync(path('cert'))},(req,res)=>{
    const up=request({host:'127.0.0.1',port,path:req.url,headers:req.headers,method:req.method},r=>{
      res.writeHead(r.statusCode,r.headers)
      r.pipe(res)
    })
    req.pipe(up)
  }).listen(0,'127.0.0.1')
  await once(proxy,'listening')
  t.after(()=>proxy.close())
  const url='https://127.0.0.1:'+proxy.address().port
  const root='http://127.0.0.1:'+port
  const auth={authorization:'Bearer '+keys[0],'content-type':'application/json'}
  assert.equal((await fetch(root+'/v1/contributions',{method:'POST',headers:auth,body:JSON.stringify(fixture('2'))})).status,422)
  assert.throws(()=>verify(dir,'accepted'))
  const original=getCACertificates('default')
  setDefaultCACertificates([readFileSync(path('cert'),'utf8')])
  t.after(()=>setDefaultCACertificates(original))
  for (const phase of ['submit','withdraw']) {
    for (const [i,key] of keys.entries()) await exercise(url,String(i+1),key,phase)
    if (phase==='submit') {
      verify(dir,'accepted')
      assert.equal((await fetch(root+'/v1/contributions/'+fixture('2').id,{headers:auth})).status,404)
    }
  }
  verify(dir,'withdrawn')
  assert.equal((await fetch(root+'/v1/contributions/'+fixture('1').id,{headers:auth})).status,401)
})
