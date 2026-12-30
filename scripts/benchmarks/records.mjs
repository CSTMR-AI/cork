// Fixed-width synthetic records. Measure field checks separately from
// end-to-end conversion. Isolated timings are not additive.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'

const [base,slot]=process.argv.slice(2)
if(slot) {
  const {Item}=await import(pathToFileURL(join(base,'Dispatch.js')))
  const input=Array.from({length:25000},(_,price)=>({price,available:price%2===0,title:'Ink 🌱 '+price}))
  const expected=input.map(r=>({...r,price:BigInt(r.price)}))
  function validate(r) {
    if(!Number.isSafeInteger(r.price)||typeof r.available!=='boolean'||
        typeof r.title!=='string'||!r.title.isWellFormed()) throw Error('bad item')
  }
  const fields=()=>{ for(const r of input) validate(r) }
  const js=()=>input.map(r=>{
    validate(r)
    return {price:BigInt(r.price),available:r.available,title:r.title}
  })
  // JS assumes trusted plain objects. Cork also checks descriptors, keys,
  // prototypes and the array itself and produces non-configurable fields.
  const tests={fields,js,scalar:()=>input.map(Item.from),bulk:()=>Item.fromMany(input)}
  const data={}
  for(const key of Object.keys(tests)) {
    const run=tests[key],ms=[]
    for(let i=-2;i<5;i++) {
      const start=performance.now(),output=run(),elapsed=performance.now()-start
      if(key!=='fields') assert.deepEqual(output,expected)
      if(i>=0) ms.push(elapsed)
    }
    data[key]=ms
  }
  console.log(JSON.stringify(data))
} else {
  assert.ok(base,'pass trusted baseline checkout')
  const root=mkdtempSync(join(tmpdir(),'cork-fields-'))
  try {
    writeFileSync(join(root,'package.json'),'{"type":"module"}')
    const slots=['previous','current','copy']
    for(const slot of slots) {
      const {build}=await import(pathToFileURL(resolve(slot==='previous'?base:'.','lang/compiler/build.mjs')))
      build(fileURLToPath(new URL('./Dispatch.crk',import.meta.url)),{out:join(root,slot),batch:true})
    }
    for(let i=0;i<6;i++) {
      for(const slot of i%2?slots.toReversed():slots) {
        const times=JSON.parse(execFileSync(process.execPath,[process.argv[1],join(root,slot),slot],{encoding:'utf8'}))
        console.log(JSON.stringify({synthetic:true,node:process.version,i,slot,times}))
      }
      if(i%2) slots.push(slots.shift())
    }
  } finally {rmSync(root,{recursive:true,force:true})}
}
