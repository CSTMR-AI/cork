// Exercise both ranking strategies on prepared data. All modes return BigInts.
import {cases,source} from './gallery.mjs'
import {median} from './adoption-report.mjs'
import {execFileSync} from 'node:child_process'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'

const [, ,base,offset]=process.argv
const modes=['js','previous','current']
if (offset) {
  const api=[]
  for(const name of Number(offset)%2?modes.slice(1).reverse():modes.slice(1))
    api[modes.indexOf(name)-1]=await import(pathToFileURL(join(base,name,'Gallery.js')))
  const casesByName={}
  for (const count of [10000,100000]) {
    const {tiles}=cases(false,count,0,true).mixed
    for (const distinct of [43,256,257,1024,count]) {
      const rows=tiles.map((row,i)=>({...row,rank:(i*7919)%distinct}))
      const expected=rows.map(({key,rank})=>[rank,key]).sort(([a,i],[b,j])=>a-b||i-j).map(x=>BigInt(x[1]))
      const runs=[()=>rows.toSorted((a,b)=>a.rank-b.rank).map(x=>BigInt(x.key)),
        ...api.map(m=>m.$batch.rank_keys.prepare(rows))]
      const times=casesByName[count+'-'+distinct]=[[],[],[]]
      const orders=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]]
      for(let i=-3;i<6;i++) for(const j of orders[(i+6+Number(offset))%6]) {
        const start=performance.now(),out=runs[j](),ms=performance.now()-start
        assert.deepEqual(out,expected)
        if(i>=0) times[j].push(ms)
      }
    }
  }
  console.log(JSON.stringify(casesByName))
} else {
  assert.ok(base,'pass trusted C10 checkout')
  const dir=mkdtempSync(join(tmpdir(),'cork-ranks-'))
  try {
    writeFileSync(join(dir,'package.json'),'{"type":"module"}')
    for(const [name,path] of [['previous',base],['current','.']]) {
      const {build}=await import(pathToFileURL(resolve(path,'lang/compiler/build.mjs')))
      build(source,{out:join(dir,name),batch:true})
    }
    const runs=[]
    for(let i=0;i<4;i++)
      runs.push(JSON.parse(execFileSync(process.execPath,[process.argv[1],dir,String(i)],{encoding:'utf8'})))
    const ms={}
    for(const k of Object.keys(runs[0])) ms[k]=modes.map((_,j)=>median(runs.flatMap(a=>a[k][j])))
    console.log(JSON.stringify({synthetic:true,node:process.version,modes,ms,runs}))
  } finally {rmSync(dir,{recursive:true,force:true})}
}
