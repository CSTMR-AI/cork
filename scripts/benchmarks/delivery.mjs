// Diagnostic substitutions only in disposable builds of trusted compilers.
// Keep the original Volumes fixtures, timing gates and result oracles.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {probeDelivery} from './probes.mjs'

const dir=mkdtempSync(join(tmpdir(),'cork-delivery-'))
const here=fileURLToPath(new URL('.',import.meta.url))
try {
  assert.ok(process.argv[2],'pass trusted compiler checkout')
  const control=process.argv[3]==='--control'
  assert.ok(control || process.argv[3]===undefined,'expected --control')
  const {build}=await import(pathToFileURL(resolve(process.argv[2],'lang/compiler/build.mjs')))
  writeFileSync(join(dir,'package.json'),'{"type":"module"}')
  build(join(here,'Volumes.crk'),{out:dir,batch:true})
  if(!control) probeDelivery(dir)
  for(const kind of ['large','unicode']) {
    const sizes=[32,128,512]
    for(let i=0;i<6;i++) {
      for(const size of i%2?sizes.toReversed():sizes) {
        const sample=JSON.parse(execFileSync(process.execPath,[join(here,'volumes.mjs'),dir,kind,control?'window':'phase',String(size)]))
        if(!control) {
          for(const key of ['toWorker','post','ack','parse','validate','query','pack','delivery','reconstruct','serialize','prepare','run','cleanup'])
            assert.ok(Number.isFinite(sample[key])&&sample[key]>=0,key)
          assert.ok(sample.parse>0 && sample.query>0 && sample.post>0)
        }
        assert.ok(sample.stages.prepared<=sample.stages.delivered &&
          sample.stages.delivered<=sample.stages.released && sample.stages.released<=sample.peak)
        console.log(JSON.stringify({synthetic:true,node:process.version,kind,i,control,page:size,within256MiB:sample.peak<=256,...sample}))
      }
      if(i%2) sizes.push(sizes.shift())
    }
  }
} finally {rmSync(dir,{recursive:true,force:true})}
