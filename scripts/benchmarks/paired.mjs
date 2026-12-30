// Pass the paths to trusted C07 and C08 checkouts in that order.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {cases,source} from './gallery.mjs'
import {median} from './adoption-report.mjs'

const specimen=fileURLToPath(new URL('./Specimen.crk',import.meta.url))
const labels=Array.from({length:4000},(_,i)=>({id:i,code:i%11===0?'invalid':String(i*17%923),
  caption:'🌱 '+(i%4?'Blue Ink':'Clay')+' '+String(i).repeat(12)}))
const ranked=labels.filter((_,i)=>i%4!==0 && i%11!==0)
  .sort((a,b)=>Number(a.code)-Number(b.code)).map(r=>BigInt(r.id))
function nativeLabels() {
  const hits=[]
  for(const row of labels) {
    const s=row.caption.toLowerCase(), n=Number(row.code)
    if(s.includes('ink') && s.includes('blue') && Number.isInteger(n) && n>=0) hits.push({rank:n,id:row.id})
  }
  return hits.sort((a,b)=>a.rank-b.rank).map(r=>BigInt(r.id))
}

function permutations(keys) {
  return keys.length?keys.flatMap(k=>permutations(keys.filter(x=>x!==k)).map(xs=>[k,...xs])):[[]]
}
function measure(runs,expected,offset) {
  const keys=Object.keys(runs),orders=permutations(keys)
  const ms=Object.fromEntries(keys.map(k=>[k,[]]))
  for(let i=-4;i<24;i++) {
    for(const k of orders[(i+orders.length*4+offset)%orders.length]) {
      const start=performance.now()
      const result=runs[k]()
      const elapsed=performance.now()-start
      assert.deepEqual(result,expected)
      if(i>=0) ms[k].push(elapsed)
    }
  }
  return ms
}

const [, ,c07,c08,task]=process.argv
if(task) {
  const load=async(name,file='Gallery')=>(await import(pathToFileURL(join(c07,name,file+'.js')))).$batch
  if (task==='pair') {
    const a=await load('c07'), b=await load('c08'), c=await load('c09')
    const {normalise:{texts,expected},mixed:{tiles},filter}=cases(false,12000,2500,true)
    const json=JSON.stringify(tiles), offset=Number(c08)*8
    const normalise=measure({js:()=>texts.map(t=>t.toLowerCase().normalize('NFC')),
      c07:()=>a.normalise(texts),c08:()=>b.normalise(texts),c09:()=>c.normalise(texts)},expected,offset)
    const filtering=measure({
      js:()=>JSON.parse(json).filter(t=>t.visible&&t.title.toLowerCase().includes('blue')).map(t=>BigInt(t.key)),
      c08:()=>b.filter_keys.prepare(JSON.parse(json))('blue'),
      c09:()=>c.filter_keys.prepare(JSON.parse(json))('blue'),
      json:()=>c.filter_keys.prepareJSON(json)('blue')},filter.expected,offset)
    const objects=measure({
      js:()=>{
        const hits=[]
        for (const t of tiles) if (t.visible && t.title.toLowerCase().includes('blue')) hits.push(t)
        return hits.map(t=>BigInt(t.key))
      },
      c08:()=>b.filter_keys([tiles],'blue')[0],
      c09:()=>c.filter_keys([tiles],'blue')[0]},filter.expected,offset)
    console.log(JSON.stringify({normalise,filtering,objects}))
  } else {
    let run=nativeLabels, close
    if(task!=='js') {
      const [version,fn]=task.split('-')
      const {createBatchWorker}=await import(pathToFileURL(join(c07,version,'crk_worker.js')))
      const worker=createBatchWorker('Specimen.js')
      close=worker.close
      const query=await worker.prepare(fn,JSON.stringify(labels))
      run=()=>query.run()
    }
    const ms=[]
    try {
      for(let i=-4;i<12;i++) {
        const start=performance.now(), result=await run(), elapsed=performance.now()-start
        assert.deepEqual(result,ranked)
        if(i>=0) ms.push(elapsed)
      }
    } finally {await close?.()}
    console.log(JSON.stringify({ms,peakMiB:process.resourceUsage().maxRSS/1024}))
  }
} else {
  assert.ok(c07 && c08,'pass trusted C07 and C08 checkouts')
  const dir=mkdtempSync(join(tmpdir(),'cork-paired-'))
  try {
    writeFileSync(join(dir,'package.json'),'{"type":"module"}')
    for(const [name,path] of [['c07',c07],['c08',c08],['c09','.']]) {
      const {build}=await import(pathToFileURL(resolve(path,'lang/compiler/build.mjs')))
      for(const file of [source,specimen]) build(file,{out:join(dir,name),batch:true})
    }
    const tasks=['js','c08-repeated','c08-indexed','c09-repeated','c09-indexed']
    const runs={}
    for(let i=0;i<3;i++) {
      for(const task of ['pair',...tasks]) {
        const result=JSON.parse(execFileSync(process.execPath,[fileURLToPath(import.meta.url),dir,String(i),task],{encoding:'utf8'}))
        ;(runs[task]??=[]).push(result)
      }
      tasks.push(tasks.shift())
    }
    const summary={}
    for(const test of ['normalise','filtering','objects']) {
      const samples=runs.pair.map(run=>run[test])
      summary[test]=Object.fromEntries(Object.keys(samples[0]).map(k=>[k,{
        pooled:median(samples.flatMap(s=>s[k])),medians:samples.map(s=>median(s[k]))}]))
    }
    for (const task of tasks) summary[task]={ms:median(runs[task].flatMap(r=>r.ms)),maxMiB:Math.max(...runs[task].map(r=>r.peakMiB))}
    console.log(JSON.stringify({synthetic:true,node:process.version,summary,runs}))
  } finally {rmSync(dir,{recursive:true,force:true})}
}
