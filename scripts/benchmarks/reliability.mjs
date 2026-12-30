// Inputs are trusted local compiler trees. JSON Lines retain individual
// samples even if a later child fails. No field data or network access.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {cpSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {median} from './adoption-report.mjs'
import {source} from './gallery.mjs'

const modes=['js','previous','batch']
const labels=['filter','search','repeated','prepared']
const orders=['forward','reverse']
const output=row=>console.log(JSON.stringify(row))

// Require a material effect beyond the observed control spread in BOTH
// independent blocks, with agreement across processes and load orders.
export function classify(rows,label) {
  const blocks=[]
  for(const block of [0,1]) {
    const stats={}
    for(const arm of ['control','candidate']) {
      const trials=rows.filter(r=>r.block===block && r.arm===arm)
      assert.equal(trials.length,4)
      assert.deepEqual(trials.map(r=>r.id).sort(),[0,1,2,3])
      for(const order of orders) assert.equal(trials.filter(r=>r.order===order).length,2)
      const times=trials.map(r=>r.results[label].times)
      const ms=modes.map(name=>median(times.flatMap(t=>{
        assert.equal(t[name].length,12)
        return t[name]
      })))
      const ratios=times.map(t=>median(t.batch)/median(t.previous))
      stats[arm]={ms,ratio:ms[2]/ms[1],ratios}
    }
    const noise=Math.max(stats.control.ratio,1/stats.control.ratio)-1
    const limit=1+Math.max(.05,noise)
    const signal=stats.candidate.ratio>limit && stats.candidate.ratios.filter(r=>r>limit).length>=3
    blocks.push({...stats,limit,signal})
  }
  const status=blocks.every(b=>b.signal)?'confirmed':
    blocks.some(b=>b.candidate.ratio>1.05)?'inconclusive':'no sustained slowdown'
  return {blocks,status}
}

function run(root,dir,order,id,flags=[]) {
  const args=[fileURLToPath(new URL('./adoption-worker.mjs',import.meta.url)),join(root,dir),
    'audit','all','0',String(id),order]
  return JSON.parse(execFileSync(process.execPath,[...flags,...args],{encoding:'utf8'}))
}

function compare(root) {
  const rows=[]
  for(const block of [0,1]) for(let id=0;id<4;id++) {
    const order=orders[(id+block)%2]
    const arms=['control','candidate']
    if ((id+block)%2) arms.reverse()
    for(const arm of arms) {
      const dir=arm==='control'?(block?'sameB':'sameA'):'candidate'
      const row={block,id,order,arm,...run(root,dir,order,id+block)}
      rows.push(row)
      output(row)
    }
  }
  const summary=Object.fromEntries(labels.map(k=>[k,classify(rows,k)]))
  output({summary})
  if (Object.values(summary).some(x=>x.status==='confirmed')) process.exitCode=1
}

// Temporary diagnostic substitutions only. No hybrid is shipped.
function components(root) {
  const path=(name,file)=>join(root,name,'batch',file)
  const runtime='crk_runtime.js'
  const a=readFileSync(path('sameA',runtime),'utf8')
  const b=readFileSync(path('candidate',runtime),'utf8')
  const rank='export function batchRank(', end='export function batchIntOr('
  for(const s of [a,b]) assert.ok(s.indexOf(rank)>=0 && s.indexOf(end)>s.indexOf(rank))
  const previousRank=a.slice(a.indexOf(rank),a.indexOf(end))
  const oldRank=b.slice(0,b.indexOf(rank))+previousRank+b.slice(b.indexOf(end))
  const padded=' '.repeat(Math.max(0,b.length-a.length))+a
  for(const [name,code] of Object.entries({moduleOnly:a,oldRank,layout:padded})) {
    cpSync(join(root,'candidate'),join(root,name),{recursive:true})
    writeFileSync(path(name,runtime),code)
  }
  // Old module + a comment-sized displacement isolates runtime source offsets.
  cpSync(path('sameA','Gallery.js'),path('layout','Gallery.js'))
  for(const variant of ['moduleOnly','oldRank','layout','jitless']) {
    for(let i=0;i<2;i++) {
      const flags=variant==='jitless'?['--jitless']:[]
      output({variant,...run(root,flags.length?'candidate':variant,orders[i],i,flags)})
    }
  }
}

async function main() {
  const [, ,base,current='.',flag]=process.argv
  assert.ok(base,'pass trusted baseline and candidate directories')
  const root=mkdtempSync(join(tmpdir(),'cork-reliability-'))
  try {
    writeFileSync(join(root,'package.json'),'{"type":"module"}')
    const versions=[]
    for(const [name,path] of [['previous',base],['batch',current]]) {
      const {build}=await import(pathToFileURL(resolve(path,'lang/compiler/build.mjs')))
      build(source,{out:join(root,'candidate',name),batch:true})
      versions.push(execFileSync('git',['hash-object',join(root,'candidate',name,'crk_runtime.js')],{encoding:'utf8'}).trim())
    }
    output({synthetic:true,node:process.version,runtimeBlobs:versions,modes})
    if (flag) assert.equal(flag,'--components')
    for(const [dir,slot] of [['sameA','previous'],['sameB','batch']])
      for(const name of modes.slice(1)) cpSync(join(root,'candidate',slot),join(root,dir,name),{recursive:true})
    if (flag) components(root)
    else compare(root)
  } finally {rmSync(root,{recursive:true,force:true})}
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) await main()
