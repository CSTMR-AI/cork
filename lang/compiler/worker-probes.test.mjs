// The timing diagnostics edit generated worker source. Apply them to a fresh
// build and run it, so a change of layout fails here and not in a long study.
import {execFileSync} from 'node:child_process'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {build} from './build.mjs'
import {source} from '../../scripts/benchmarks/gallery.mjs'
import {atHandlerEnd,probeCost,probeDelivery} from '../../scripts/benchmarks/probes.mjs'

const benchmarks=new URL('../../scripts/benchmarks/',import.meta.url)
const script=name=>fileURLToPath(new URL(name,benchmarks))
function fresh(t,input) {
  const dir=mkdtempSync(join(tmpdir(),'cork-probes-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  writeFileSync(join(dir,'package.json'),'{"type":"module"}')
  build(input,{out:dir,batch:true})
  return dir
}
// Before abandoned requests existed, send() directly followed the handler.
function olderLayout(dir) {
  const file=join(dir,'crk_worker.js'), code=readFileSync(file,'utf8')
  const end=code.indexOf('\n  })\n',code.indexOf("thread.on('message'"))+'\n  })\n'.length
  const send=code.indexOf('  function send('), next=code.indexOf('\n  }\n',send)+'\n  }\n'.length
  assert.ok(end<send && send<next)
  writeFileSync(file,code.slice(0,end)+code.slice(send,next)+code.slice(end,send)+code.slice(next))
  assert.ok(readFileSync(file,'utf8').includes('\n  })\n  function send('))
}
const run=(...args)=>JSON.parse(execFileSync(process.execPath,args,{encoding:'utf8',timeout:60000}))

for (const layout of ['current','older']) {
  test(`delivery.mjs can instrument the ${layout} worker layout`,t=>{
    const dir=fresh(t,script('Volumes.crk'))
    if (layout==='older') olderLayout(dir)
    probeDelivery(dir)
    // volumes.mjs checks every identifier and the number of page replies.
    const sample=run(script('volumes.mjs'),dir,'unicode','phase','512')
    for (const key of ['toWorker','post','ack','parse','validate','query','pack','delivery','reconstruct'])
      assert.ok(Number.isFinite(sample[key]) && sample[key]>=0,key)
    assert.ok(sample.parse>0 && sample.query>0 && sample.post>0 && sample.reconstruct>0)
  })
  test(`worker-cost.mjs can instrument the ${layout} worker layout`,t=>{
    const dir=fresh(t,source)
    if (layout==='older') olderLayout(dir)
    probeCost(dir)
    // The probe mode checks results and expects one message per query.
    const {samples}=run(script('worker-cost.mjs'),dir,'1000','warm','probe')
    for (const {stages,messages} of samples) {
      assert.ok(stages.execution>0 && stages.delivery>0 && stages.reconstruct>0)
      for (const times of messages) assert.ok(times.length===5 && times.every(Number.isFinite))
    }
    assert.ok(run(script('worker-cost.mjs'),dir,'1000','profile','current').samples[0].stages.parse>0)
  })
}
test('a missing handler is reported, not skipped',()=>{
  assert.throws(()=>atHandlerEnd('no worker here','x()'),/message handler/)
})
test('the other source substitutions still match a fresh worker',t=>{
  const code=readFileSync(join(fresh(t,source),'crk_worker.js'),'utf8')
  // transfers.mjs and the clone arm of worker-cost.mjs.
  for (const needle of ['const pageSize=1024*1024','const packed=pack(value)']) assert.equal(code.split(needle).length,2,needle)
})
