// Additional stress cases. Keep Archive and its separate RSS gates intact.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {median} from './adoption-report.mjs'

const fixtures={
  unicode:['matching',8192,'東京Ω🌱'.repeat(800)],
  negative:['matching',8192,'papyrus '.repeat(1024)],
  large:['identifiers',131072,'a'.repeat(448)],
  ties:['ranked',65536,'b'.repeat(960)]
}
const rank=id=>id*37%257
async function trial(dir,kind,mode,profile) {
  const stages={}
  const mark=key=>{ if(profile) stages[key]=process.resourceUsage().maxRSS/1024 }
  const [name,count,pad]=fixtures[kind]
  function* pages() {
    for(let start=0;start<count;start+=128) {
      const rows=[]
      for(let id=start;id<start+128;id++) {
        const suffix=kind==='unicode'?['İNK','InK','INK','ink','ıNK'][id%5]:''
        rows.push({id,rank:rank(id),body:pad+id+suffix})
      }
      yield JSON.stringify(rows)
    }
  }
  const start=performance.now()
  let ids
  if(mode==='js') {
    const rows=[]
    for(const text of pages()) rows.push(...JSON.parse(text))
    const result=name==='matching'?rows.filter(r=>r.body.toLowerCase().includes('ink')):
      name==='ranked'?rows.toSorted((a,b)=>a.rank-b.rank):rows
    ids=result.map(r=>BigInt(r.id))
  } else {
    const {createBatchWorker}=await import(pathToFileURL(join(dir,'crk_worker.js')))
    const worker=createBatchWorker('Volumes.js')
    try {
      const snapshot=await worker.preparePages(name,pages())
      mark('prepared')
      try { ids=await snapshot.run(); mark('delivered') }
      finally { await snapshot.release(); mark('released') }
    } finally { await worker.close() }
  }
  const ms=performance.now()-start, peak=process.resourceUsage().maxRSS/1024
  // Independent oracle, outside both timing and process high-water sampling.
  let expected=Array.from({length:count},(_,i)=>i)
  if(kind==='unicode') expected=expected.filter(i=>[1,2,3].includes(i%5))
  if(kind==='negative') expected=[]
  if(kind==='ties') expected.sort((a,b)=>rank(a)-rank(b)||a-b)
  assert.deepEqual(ids,expected.map(BigInt))
  return {ms,peak,count,returned:ids.length,stages}
}

const [base,kind,mode]=process.argv.slice(2)
if(mode) console.log(JSON.stringify(await trial(base,kind,mode,process.argv[5]==='--profile')))
else {
  assert.ok(base,'pass trusted C13 checkout')
  const profile=kind==='--profile'
  assert.ok(!kind || profile,'expected --profile')
  const root=mkdtempSync(join(tmpdir(),'cork-volumes-'))
  try {
    writeFileSync(join(root,'package.json'),'{"type":"module"}')
    for(const [name,path] of [['previous',base],['current','.']]) {
      const {build}=await import(pathToFileURL(resolve(path,'lang/compiler/build.mjs')))
      build(fileURLToPath(new URL('./Volumes.crk',import.meta.url)),{out:join(root,name),batch:true})
    }
    for(const kind of Object.keys(fixtures)) {
      const modes=['js','previous','current']
      const data=Object.fromEntries(modes.map(name=>[name,[]]))
      for(let i=0;i<3;i++) {
        for(const mode of modes) data[mode].push(JSON.parse(execFileSync(process.execPath,
          [process.argv[1],join(root,mode),kind,mode,...(profile?['--profile']:[])],{encoding:'utf8'})))
        modes.push(modes.shift())
      }
      for(const [mode,runs] of Object.entries(data)) console.log(JSON.stringify({
        synthetic:true,node:process.version,kind,mode,ms:median(runs.map(r=>r.ms)),
        peak:Math.max(...runs.map(r=>r.peak)),runs
      }))
    }
  } finally {rmSync(root,{recursive:true,force:true})}
}
