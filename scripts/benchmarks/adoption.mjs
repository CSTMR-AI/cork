import {execFileSync} from 'node:child_process'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {build} from '../../lang/compiler/build.mjs'
import {report} from './adoption-report.mjs'
import {source} from './gallery.mjs'

const kind=process.argv[2] || 'timing'
if (!['timing','scale','gate'].includes(kind)) throw Error('expected timing, scale or gate')
const worker=fileURLToPath(new URL('./adoption-worker.mjs',import.meta.url))
const root=mkdtempSync(join(tmpdir(),'cork-adoption-'))
try {
  for (const name of ['default','batch']) build(source,{out:join(root,name),batch:name==='batch'})
  const runs=[]
  const modes=kind==='scale'?['js','default','fresh','batch']:['all']
  for (let trial=1;trial<=3;trial++) {
    for (const size of kind==='scale'?[1000,10000,100000]:[0]) {
      for (const mode of modes) {
        const output=execFileSync(process.execPath,[worker,root,kind,mode,String(size),String(trial)],{encoding:'utf8'})
        if (kind==='gate') runs.push(JSON.parse(output))
        else process.stdout.write(output)
      }
    }
    modes.push(modes.shift())
  }
  if (kind==='gate') {
    const {results,failures}=report(runs)
    console.table(Object.fromEntries(Object.entries(results).map(([name,{ms,...ratios}])=>[name,ratios])))
    if (failures.length) throw Error(failures.join('\n'))
  }
} finally { rmSync(root,{recursive:true,force:true}) }
