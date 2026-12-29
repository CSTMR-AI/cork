// Fixed synthetic inputs. Time the entire public call including copies.
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from '../../lang/compiler/build.mjs'

const file=fileURLToPath(new URL('./Rows.crk',import.meta.url))
const out=mkdtempSync(join(tmpdir(),'cork-bulk-'))
try {
  const {path}=build(file,{out,batch:true})
  const api=await import(pathToFileURL(path))
  const count=25000
  const items=Array.from({length:count},(_,i)=>({price:i+3,quantity:i%5}))
  const titles=items.map((_,i)=>(i%7?'fern':'🌱')+i)
  const results=[]
  for (const [name,rows,shared,reference] of [
    ['total',items,[],x=>BigInt(x.price)*BigInt(x.quantity)],
    ['matches',titles,['🌱'],s=>s.startsWith('🌱')]
  ]) {
    const expected=rows.map(reference)
    const calls={js:()=>rows.map(reference),scalar:()=>rows.map(x=>api[name](x,...shared)),batch:()=>api.$batch[name](rows,...shared)}
    const times={js:[],scalar:[],batch:[]}
    const keys=Object.keys(calls)
    for (let trial=-3;trial<12;trial++) {
      const order=keys.slice()
      if (trial%2) order.reverse()
      for (const key of order) {
        const start=performance.now()
        const actual=calls[key]()
        const ms=performance.now()-start
        assert.deepEqual(actual,expected)
        if (trial>=0) times[key].push(ms)
      }
      keys.push(keys.shift())
    }
    const medianMs=Object.fromEntries(Object.entries(times).map(([k,values])=>{
      const sorted=values.toSorted((a,b)=>a-b)
      return [k,(sorted[5]+sorted[6])/2]
    }))
    results.push({name,count,parity:true,medianMs,times})
  }
  console.log(JSON.stringify({synthetic:true,node:process.version,platform:process.platform,arch:process.arch,results}))
} finally { rmSync(out,{recursive:true,force:true}) }
