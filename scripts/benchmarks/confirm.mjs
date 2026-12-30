// Trusted compiler checkouts only. Preserve every child result as JSONL.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {cpSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {median} from './adoption-report.mjs'

const arms=['previous','current','copy']
const percentile=(xs,p)=>xs.toSorted((a,b)=>a-b)[Math.ceil(xs.length*p)-1]
const report=row=>console.log(JSON.stringify(row))

export function assess(rows,metric) {
  const blocks=[0,1].map(block=>{
    const rounds=rows.filter(r=>r.block===block)
    assert.deepEqual(rounds.map(r=>r.round).sort(),[0,1,2,3,4,5])
    const values={}
    for(const slot of arms) {
      values[slot]=rounds.map(row=>{
        const xs=row[slot][metric]
        assert.equal(xs.length,metric==='gap'||metric==='ms'&&row.kind==='worker'?24:1)
        assert.ok(xs.every(x=>Number.isFinite(x)&&x>0))
        return xs
      })
    }
    const stat=xs=>metric==='gap'?percentile(xs,.95):metric==='peak'?Math.max(...xs):median(xs)
    const [before,after,copy]=arms.map(k=>stat(values[k].flat()))
    const anchor=block?after:before
    const limit=Math.max(1.10,copy/anchor,anchor/copy)
    const ratios=values.current.map((xs,i)=>stat(xs)/stat(values.previous[i]))
    return {before,after,copy,limit,ratios,signal:after/before>limit && ratios.filter(r=>r>limit).length>=4}
  })
  const status=blocks.every(b=>b.signal)?'confirmed':blocks.some(b=>b.after/b.before>1.10)?'inconclusive':'no sustained slowdown'
  return {metric,blocks,status}
}

// The first block copies the baseline, the second copies the candidate.
// The absolute budget is independent of the timing noise classification.
const bounded=new Set(['global','chunks','rows','asyncRows','unicode','negative','large','ties'])
export function exceedsBudget(rows) {
  return rows.some(r=>bounded.has(r.kind) &&
    (r.current.peak[0]>256 || r.block===1 && r.copy.peak[0]>256))
}

async function confirm(base,flag) {
  assert.ok(!flag || ['--whole-inputs','--records','--stress'].includes(flag),'expected --whole-inputs, --records or --stress')
  const archive={global:'current-stream',chunks:'current-parts'}
  if(flag==='--records') Object.assign(archive,{rows:'current-rows',asyncRows:'async-rows'})
  if(flag==='--whole-inputs') Object.assign(archive,{whole:'current',transfer:'current-transfer'})
  const stress=flag==='--stress'
  const kinds=stress?['unicode','negative','large','ties']:['worker',...Object.keys(archive)]
  assert.ok(base,'pass trusted C14 checkout')
  const root=mkdtempSync(join(tmpdir(),'cork-confirm-'))
  const here=fileURLToPath(new URL('.',import.meta.url))
  try {
    writeFileSync(join(root,'package.json'),'{"type":"module"}')
    const rows=[]
    for(const block of [0,1]) {
      const dir=join(root,String(block))
      for(const [slot,path] of [['previous',base],['current','.']]) {
        const {build}=await import(pathToFileURL(resolve(path,'lang/compiler/build.mjs')))
        for(const name of stress?['Volumes']:['Gallery','Archive']) build(join(here,name+'.crk'),{out:join(dir,slot,name),batch:true})
      }
      cpSync(join(dir,block?'current':'previous'),join(dir,'copy'),{recursive:true})
      for(const kind of kinds) {
        const order=[...arms]
        for(let round=0;round<6;round++) {
          const slots=(round+block)%2?order.toReversed():[...order]
          const row={block,round,kind,slots,synthetic:true,node:process.version}
          for(const slot of slots) {
            const worker=kind==='worker'
            const args=stress?['volumes.mjs',join(dir,slot,'Volumes'),kind,slot,'--profile']:
              worker?['worker-cost.mjs',join(dir,slot,'Gallery'),'10000','steady',slot]:
              ['memory.mjs',join(dir,slot,'Archive'),archive[kind]]
            args[0]=join(here,args[0])
            const result=JSON.parse(execFileSync(process.execPath,args,{encoding:'utf8'}))
            row[slot]=worker?{ms:result.samples.map(s=>s.ms),gap:result.samples.map(s=>s.gap),peak:[result.peak]}:
              {ms:[result.ms],peak:[stress?result.peak:result.peakMiB],...(stress?{stages:result.stages,returned:result.returned}:{})}
          }
          report(row)
          rows.push(row)
          if (round%2) order.push(order.shift())
        }
      }
    }
    for(const kind of kinds) {
      const subset=rows.filter(row=>row.kind===kind)
      for(const metric of kind==='worker'?['ms','gap','peak']:['ms','peak']) {
        const result=assess(subset,metric)
        report({kind,...result})
        if(result.status==='confirmed') process.exitCode=1
      }
      if(exceedsBudget(subset)) {
        report({kind,error:'candidate exceeded 256 MiB'})
        process.exitCode=1
      }
    }
  } finally {rmSync(root,{recursive:true,force:true})}
}

if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) await confirm(process.argv[2],process.argv[3])
