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
  const {filter,mixed:{tiles}}=cases(false,12000,2500,true)
  const api=await Promise.all(modes.slice(1).map(name=>import(pathToFileURL(join(base,name,'Gallery.js')))))
  const times=[[],[],[]]
  function js() {
    const out=[]
    for(const x of tiles) if(x.visible && x.title.toLowerCase().includes('blue')) out.push(x)
    return out.map(r=>BigInt(r.key))
  }
  const runs=[js,...api.map(a=>()=>a.$batch.filter_keys([tiles],'blue')[0])]
  const orders=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]]
  for(let i=-6;i<24;i++) for(const j of orders[(i+6+Number(offset))%6]) {
    const start=performance.now(),out=runs[j](),ms=performance.now()-start
    assert.deepEqual(out,filter.expected)
    if(i>=0) times[j].push(ms)
  }
  console.log(JSON.stringify(times))
} else {
  assert.ok(base,'pass trusted C09 checkout')
  const dir=mkdtempSync(join(tmpdir(),'cork-objects-'))
  try {
    writeFileSync(join(dir,'package.json'),'{"type":"module"}')
    for(const [name,path] of [['previous',base],['current','.']]) {
      const {build}=await import(pathToFileURL(resolve(path,'lang/compiler/build.mjs')))
      build(source,{out:join(dir,name),batch:true})
    }
    const runs=[]
    for(let i=1;i<=6;i++)
      runs.push(JSON.parse(execFileSync(process.execPath,[process.argv[1],dir,String(i)],{encoding:'utf8'})))
    const ms=modes.map((_,j)=>median(runs.flatMap(a=>a[j])))
    console.log(JSON.stringify({synthetic:true,node:process.version,modes,ms,runs}))
  } finally {rmSync(dir,{recursive:true,force:true})}
}
