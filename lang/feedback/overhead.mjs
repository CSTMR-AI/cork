// Alternate order to reduce warm-up and load bias. Retain no trial evidence.
import { spawnSync } from 'node:child_process'
import { mkdtempSync,rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { start } from './store.mjs'
const dir=mkdtempSync(join(tmpdir(),'feedback-perf-'))
process.env.CORK_FEEDBACK_HOME=dir
delete process.env.CORK_FEEDBACK_SESSION
const session=start('probe','overhead','control','low','1',true).session
const path=name=>fileURLToPath(new URL('../'+name,import.meta.url))
const samples=[[],[]]
try {
  for (let i=0;i<13;i++) for (const on of i%2?[0,1]:[1,0]) {
    const env={...process.env,...(on && {CORK_FEEDBACK_SESSION:session})}
    const t=performance.now()
    const r=spawnSync(process.execPath,[path('cork'),'check',path('examples/preview.crk'),'--json'],{env})
    const ms=performance.now()-t
    if (r.status!==0) throw r.error??Error('Check failed')
    if (i) samples[on].push(ms)
  }
  const [off,on]=samples.map(a=>a.sort((a,b)=>a-b)).map(a=>(a[5]+a[6])/2)
  console.log(JSON.stringify({node:process.version,off,on,deltaMs:on-off,samples}))
} finally { rmSync(dir,{recursive:true,force:true}) }
