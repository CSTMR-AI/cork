// No external storage, application data or network. A baseline checkout is
// executable code. Supply only a trusted local copy.
import {build} from '../../lang/compiler/build.mjs'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'

const file=fileURLToPath(new URL('./Studio.crk',import.meta.url))
const series=(n,fn)=>Array.from({length:n},(_,i)=>fn(i))
function workloads(small) {
  const kits=series(small?16:2500,i=>({label:'kit '+i,parts:series(i%7,j=>({units:j+1,cost:i*3+j})),
    discount:i%50,archived:i%5===0}))
  const tiles=series(small?96:12000,i=>({key:i,rank:i*13%43,visible:i%9!==0,
    title:(i%3?'🌱 Blue ink':'Amber')+' / '+i+' / '+(i%2?'Sky':'clay')}))
  const keys=series(small?40:400,i=>i%31===30?i-1:i)
  const traces=series(small?12:600,i=>[
    ['open','wash','paint','dry','seal'],['paint','open','seal'],['open','paint','paint','seal'],
    ['open','paint','erase','seal'],['open','discard'],[]
  ][i%6])
  return {
    transform:{count:kits.length,run:m=>m.$batch?m.$batch.quote(kits):kits.map(x=>m.quote(x)),
      expected:kits.map(k=>{
        const gross=k.parts.reduce((n,p)=>n+BigInt(p.units)*BigInt(p.cost),0n)
        const net=gross-BigInt(k.discount)
        return {total:net>0n?net:0n,label:k.label.toUpperCase(),quantities:k.parts.map(p=>BigInt(p.units)),eligible:!k.archived&&net>0n}
      })},
    search:{count:tiles.length,run:m=>m.$batch?m.$batch.search([tiles],'blue')[0]:m.search(tiles,'blue'),
      expected:tiles.filter(t=>t.visible&&t.title.toLowerCase().includes('blue')).sort((a,b)=>a.rank-b.rank).map(t=>BigInt(t.key))},
    orchestration:{count:keys.length,run:(m,r)=>publish(m,r,keys),expected:expectedPublish(keys)},
    trace:{count:traces.length,run:m=>m.$batch?m.$batch.audit(traces):traces.map(xs=>m.audit(xs)),
      expected:traces.map(xs=>{
        const open=xs.indexOf('open'), paint=xs.indexOf('paint',open+1)
        return {ordered:open>=0&&paint>=0&&xs.indexOf('seal',paint+1)>=0,
          once:xs.filter(x=>x==='paint').length===1,clean:!xs.some(x=>x==='erase'||x==='discard')}
      })}
  }
}

// A unique write may commit and lose its reply. A duplicate request reuses
// the stored receipt. Permanent failures exhaust the two-attempt budget.
async function publish(m,r,keys) {
  const ledger=new Map(),calls=[],writes=[],results=[]
  const host={gallery:{async store(id) {
    const key=Number(id)
    calls.push(key)
    await Promise.resolve()
    if (ledger.has(key)) return ledger.get(key)
    if (key%17===0) throw Error('unavailable')
    const receipt=key+1000
    ledger.set(key,receipt)
    writes.push(key)
    if (key%4===0) throw Error('reply lost')
    return receipt
  }}}
  const app=await m.start({Js:r.real_js},{host})
  try {
    for (const key of keys) {
      const row=await app.publish(key)
      results.push(row.tag==='Ok'?row.args[0]:row.args[0].tag)
    }
  } finally { await app.stop() }
  return {calls,writes,results}
}

function expectedPublish(keys) {
  const writes=[...new Set(keys.filter(k=>k%17!==0))]
  const calls=keys.flatMap((k,i)=>k%17===0 || k%4===0 && keys.indexOf(k)===i ? [k,k]:[k])
  return {writes,calls,results:keys.map(k=>k%17===0?'JsError':BigInt(k)+1000n)}
}

export async function study({baseline,small=false,only,source=file,cases=workloads}={}) {
  const root=mkdtempSync(join(tmpdir(),'cork-studio-'))
  try {
    const modes={default:build,batch:build}
    if (baseline) modes.previous=(await import(pathToFileURL(resolve(baseline,'lang/compiler/build.mjs')))).build
    const modules={}
    for (const [mode,compile] of Object.entries(modes)) {
      const out=join(root,mode)
      const {path}=compile(source,{out,batch:mode!=='default'})
      modules[mode]=[await import(pathToFileURL(path)),await import(pathToFileURL(join(out,'crk_runtime.js')))]
    }
    const results={}
    for (const [name,{count,run,expected}] of Object.entries(cases(small))) {
      if (only && only!==name) continue
      const names=Object.keys(modes)
      const ms=Object.fromEntries(names.map(k=>[k,[]]))
      for (let i=small?0:-4;i<(small?1:12);i++) {
        const order=names.slice()
        if (names.length===3 && i%2) order.reverse()
        for (const key of order) {
          const start=performance.now()
          const value=await run(...modules[key])
          const elapsed=performance.now()-start
          assert.deepEqual(value,expected,name+' / '+key)
          if (i>=0) ms[key].push(elapsed)
        }
        names.push(names.shift())
      }
      results[name]={count,parity:true,ms}
    }
    assert.ok(Object.keys(results).length)
    return {synthetic:true,node:process.version,results}
  } finally { rmSync(root,{recursive:true,force:true}) }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url)
  console.log(JSON.stringify(await study({baseline:process.argv[2],only:process.argv[3]})))
