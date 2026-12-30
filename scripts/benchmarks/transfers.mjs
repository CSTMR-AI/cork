// Diagnostic substitutions only, never change the user's generated files.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {cpSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {build} from '../../lang/compiler/build.mjs'
import {median} from './adoption-report.mjs'

const root=mkdtempSync(join(tmpdir(),'cork-transfers-'))
try {
  const here=fileURLToPath(new URL('.',import.meta.url))
  const out=join(root,'1024')
  build(join(here,'Archive.crk'),{out,batch:true})
  writeFileSync(join(root,'package.json'),'{"type":"module"}')
  const sizes=[256,1024,4096]
  for(const size of [256,4096]) {
    const dir=join(root,String(size))
    cpSync(out,dir,{recursive:true})
    const path=join(dir,'crk_worker.js')
    const code=readFileSync(path,'utf8')
    assert.ok(code.includes('const pageSize=1024*1024'))
    writeFileSync(path,code.replace('const pageSize=1024*1024','const pageSize='+size+'*1024'))
  }
  const results=new Map(sizes.map(size=>[size,[]]))
  for(let i=0;i<6;i++) {
    for(const size of i%2?sizes.toReversed():sizes) {
      const row=JSON.parse(execFileSync(process.execPath,[join(here,'memory.mjs'),
        join(root,String(size)),'current-transfer','profile'],{encoding:'utf8'}))
      results.get(size).push(row)
    }
    if(i%2) sizes.push(sizes.shift())
  }
  for(const [size,runs] of results) console.log(JSON.stringify({synthetic:true,node:process.version,
    targetCodeUnits:size*1024,ms:median(runs.map(r=>r.ms)),peak:Math.max(...runs.map(r=>r.peakMiB)),runs}))
} finally {rmSync(root,{recursive:true,force:true})}
