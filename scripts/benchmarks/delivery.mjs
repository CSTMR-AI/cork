// Diagnostic substitutions only in disposable builds of trusted compilers.
// Keep the original Volumes fixtures, timing gates and result oracles.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'

const dir=mkdtempSync(join(tmpdir(),'cork-delivery-'))
const here=fileURLToPath(new URL('.',import.meta.url))
function instrument(file,changes) {
  let text=readFileSync(join(dir,file),'utf8')
  for(const [needle,patch] of changes) {
    assert.equal(text.split(needle).length,2,'expected a single probe site for '+needle)
    text=text.replace(needle,()=>patch)
  }
  writeFileSync(join(dir,file),text)
}
try {
  assert.ok(process.argv[2],'pass trusted compiler checkout')
  const control=process.argv[3]==='--control'
  assert.ok(control || process.argv[3]===undefined,'expected --control')
  const {build}=await import(pathToFileURL(resolve(process.argv[2],'lang/compiler/build.mjs')))
  writeFileSync(join(dir,'package.json'),'{"type":"module"}')
  build(join(here,'Volumes.crk'),{out:dir,batch:true})
  if(!control) instrument('crk_runtime.js',[
    ['rows=JSON.parse(text)','const t=performance.now(); rows=JSON.parse(text); globalThis.parseMs=performance.now()-t']
  ])
  if(!control) instrument('crk_worker.js',[
    ['      let value\n      if (op=', '      const received=performance.now();globalThis.parseMs=0;let value\n      if (op='],
    ['const packed=pack(value)','const computed=performance.now();const packed=pack(value)'],
    ['parentPort.postMessage({id,value}', 'parentPort.postMessage({id,value,op,received,computed,parse:globalThis.parseMs,sent:performance.now()}'],
    ['thread.postMessage({id,op,key,name,json})',`if(op==='append') globalThis.pageSent=performance.now()
        thread.postMessage({id,op,key,name,json})
        if(op==='append') globalThis.volumeProbe.post+=performance.now()-globalThis.pageSent`],
    ['({id,value,error})=>{',`({id,value,error,op,received,computed,parse,sent})=>{
      const arrival=performance.now(), stats=globalThis.volumeProbe
      if(op==='append') {
        stats.messages++
        stats.toWorker+=received-globalThis.pageSent
        stats.ack+=arrival-sent
        stats.parse+=parse
        stats.validate+=computed-received-parse
      }
      if(op==='run') {
        stats.query+=computed-received
        stats.pack+=sent-computed
        stats.delivery+=arrival-sent
      }`],
    ['\n  })\n  function send(', "\n    if(op==='run') stats.reconstruct+=performance.now()-arrival\n  })\n  function send("]
  ])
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
