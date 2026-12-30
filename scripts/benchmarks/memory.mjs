// Explicit local trial. The 256 MiB budget applies to the measured process
// including its worker. Baselines deliberately run without an RSS cap.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {median} from './adoption-report.mjs'

const count=8192, budget=256, width=128
const expected=Array.from({length:count},(_,i)=>i).filter(i=>i%3 && i%5).map(BigInt)
// Same records and order as pages(), encoded individually by the producer.
function* records() {
  const padding='Paper stock. '.repeat(625)
  for(let id=0;id<count;id++)
    yield JSON.stringify({id,title:'Folio '+id,category:'Sample '+id%7,
      body:(id%3?'BLUE ':'Gray ')+padding+id+(id%5?' Ink':' Dye')})
}
function* pages(size) {
  const padding='Paper stock. '.repeat(625)
  for(let start=0;start<count;start+=size) {
    const rows=[]
    for(let id=start;id<Math.min(count,start+size);id++)
      rows.push({id,title:'Folio '+id,category:'Sample '+id%7,
        body:(id%3?'BLUE ':'Gray ')+padding+id+(id%5?' Ink':' Dye')})
    yield JSON.stringify(rows)
  }
}
function select(json) {
  return JSON.parse(json).filter(p=>p.body.toLowerCase().includes('blue') &&
    p.body.toLowerCase().includes('ink') && p.title.toLowerCase().includes('folio')).map(p=>BigInt(p.id))
}
async function trial(dir,mode,profile) {
  // Process-wide high-water marks capture temporary peaks between checkpoints.
  const stages={}
  const mark=label=>{
    if (profile) stages[label]={rss:process.memoryUsage.rss()/1048576,peak:process.resourceUsage().maxRSS/1024}
  }
  mark('start')
  const start=performance.now(), output=[]
  const parts=pages(mode.includes('-') && mode!=='current-transfer'?width:count)
  if (mode.startsWith('js')) {
    for(const text of parts) output.push(...select(text))
  } else {
    const {createBatchWorker}=await import(pathToFileURL(join(dir,'crk_worker.js')))
    const worker=createBatchWorker('Archive.js')
    mark('launch')
    try {
      if (mode.endsWith('-stream') || mode.endsWith('-rows')) {
        const query=mode==='async-rows'
          ? await worker.prepareRows('select_ids',(async function*(){yield* records()})())
          : mode.endsWith('-rows')
          ? await worker.prepareRows('select_ids',records())
          : await worker.preparePages('select_ids',parts)
        mark('prepared')
        try {output.push(...await query.run()); mark('result')}
        finally {await query.release()}
      } else if (mode==='current-parts' || mode==='previous-chunks') {
        for await(const ids of worker.chunks('select_ids',parts)) output.push(...ids)
      } else {
        for(const text of parts) {
          mark('encoded')
          const query=mode==='current-transfer'
            ? await worker.prepare('select_ids',text,'paged')
            : await worker.prepare('select_ids',text)
          mark('prepared')
          try {output.push(...await query.run()); mark('result')}
          finally {await query.release()}
        }
      }
    } finally {await worker.close()}
  }
  mark('closed')
  const ms=performance.now()-start
  assert.deepEqual(output,expected)
  return {ms,stages,peakMiB:process.resourceUsage().maxRSS/1024}
}

const [, ,base,mode]=process.argv
if (mode && !mode.startsWith('--')) console.log(JSON.stringify(await trial(base,mode,process.argv[4])))
else {
  assert.ok(base,'pass trusted C11 checkout')
  const root=mkdtempSync(join(tmpdir(),'cork-memory-'))
  try {
    writeFileSync(join(root,'package.json'),'{"type":"module"}')
    for (const [name,path] of [['previous',base],['current','.']]) {
      const {build}=await import(pathToFileURL(resolve(path,'lang/compiler/build.mjs')))
      build(fileURLToPath(new URL('./Archive.crk',import.meta.url)),{out:join(root,name),batch:true})
    }
    const modes=['js','previous','current','js-parts','previous-parts','current-parts']
    if (process.argv.includes('--ingest')) modes.push('previous-chunks','current-stream')
    if (process.argv.includes('--transfer')) modes.push('current-transfer')
    const globalBudget=process.argv.includes('--global-budget')
    if (globalBudget) {
      assert.ok(process.argv.includes('--ingest'),'pass --ingest with --global-budget and a C12 or later checkout')
      modes.push('previous-stream')
    }
    if (process.argv.includes('--rows')) {
      const expectedRows=records()
      for(const page of pages(width)) for(const row of JSON.parse(page))
        assert.deepEqual(JSON.parse(expectedRows.next().value),row)
      assert.ok(expectedRows.next().done)
      modes.push('current-rows')
    }
    if (process.argv.includes('--reverse')) modes.reverse()
    const runs=Object.fromEntries(modes.map(name=>[name,[]]))
    for(let i=0;i<3;i++) {
      for(const name of modes) runs[name].push(JSON.parse(execFileSync(process.execPath,
        [fileURLToPath(import.meta.url),join(root,name.split('-')[0]),name,...(process.argv.includes('--profile')?['profile']:[])],{encoding:'utf8'})))
      modes.push(...modes.splice(0,2))
    }
    const summary={}
    for(const [name,values] of Object.entries(runs)) {
      const peaks=values.map(x=>x.peakMiB)
      summary[name]={ms:median(values.map(x=>x.ms)),peak:median(peaks),max:Math.max(...peaks)}
    }
    console.log(JSON.stringify({synthetic:true,node:process.version,count,width,budget,summary,runs}))
    if (summary['current-rows']) assert.ok(summary['current-rows'].max<=budget,'row stream exceeded 256 MiB')
    if (globalBudget) assert.ok(summary['current-stream'].max<=budget,'global paged worker exceeded 256 MiB')
    assert.ok(summary['current-parts'].max<=budget,'partitioned worker exceeded 256 MiB')
  } finally {rmSync(root,{recursive:true,force:true})}
}
