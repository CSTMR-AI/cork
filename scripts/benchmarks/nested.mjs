// Both compilers execute trusted local code. Use an isolated baseline checkout.
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from '../../lang/compiler/build.mjs'

const file=fileURLToPath(new URL('./Orders.crk',import.meta.url))
const root=mkdtempSync(join(tmpdir(),'cork-orders-'))
const numbers=Array.from({length:25000},(_,i)=>BigInt(i))
const lines=numbers.map((n,i)=>({item:{price:i,title:'Note '+i},quantity:i%5}))
const orders=lines.slice(0,2500).map(primary=>({primary,extras:[primary]}))
const actions=numbers.slice(0,3000).map((n,i)=>i%3 ? {tag:'Put',args:[n]} : {tag:'Clear',args:[]})
const handlers={Put:async n=>n+1n,Clear:async()=>null}
const signal=new AbortController().signal
const convert=line=>({item:{price:BigInt(line.item.price),title:line.item.title},quantity:BigInt(line.quantity)})

// Equivalent serial host adapter on the last compiler, including preflight.
async function manual(Action) {
  const table=Object.create(null)
  for (const name of ['Put','Clear']) {
    const fn=Object.getOwnPropertyDescriptor(handlers,name)?.value
    if (typeof fn!=='function') throw new TypeError('missing handler')
    table[name]=fn
  }
  signal.throwIfAborted()
  const results=[]
  for (const row of Action.fromMany(actions)) {
    signal.throwIfAborted()
    const fn=table[row.tag]
    results.push(await fn(...row.args,signal))
  }
  signal.throwIfAborted()
  return results
}

try {
  const runs={}
  const compilers={current:build}
  if (process.argv[2]) compilers.baseline=(await import(pathToFileURL(resolve(process.argv[2],'lang/compiler/build.mjs')))).build
  for (const [key,compile] of Object.entries(compilers)) {
    const {path}=compile(file,{out:join(root,key),batch:true})
    const {$batch,Action}=await import(pathToFileURL(path))
    runs[key]={leaf:()=>$batch.increment(numbers),nested:()=>$batch.amount(lines),
      roundtrip:()=>$batch.keep(orders),dispatch:()=>key==='baseline' ? manual(Action) : Action.matchManyAsync(actions,handlers,signal)}
  }
  const expected={leaf:numbers.map(x=>x+1n),nested:lines.map(x=>BigInt(x.item.price)*BigInt(x.quantity)),
    roundtrip:orders.map(x=>({primary:convert(x.primary),extras:x.extras.map(convert)})),
    dispatch:actions.map(x=>x.tag==='Clear'?null:x.args[0]+1n)}
  const results={}
  for (const [name,reference] of Object.entries(expected)) {
    const keys=Object.keys(runs)
    const ms=Object.fromEntries(keys.map(key=>[key,[]]))
    for (let trial=-4;trial<12;trial++) {
      for (const key of keys) {
        const start=performance.now()
        const actual=await runs[key][name]()
        const elapsed=performance.now()-start
        assert.deepEqual(actual,reference)
        if (trial>=0) ms[key].push(elapsed)
      }
      keys.reverse()
    }
    results[name]={rows:reference.length,parity:true,ms}
  }
  console.log(JSON.stringify({synthetic:true,node:process.version,results}))
} finally { rmSync(root,{recursive:true,force:true}) }
