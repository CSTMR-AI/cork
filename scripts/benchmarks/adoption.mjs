import {execFileSync} from 'node:child_process'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from '../../lang/compiler/build.mjs'
import {report} from './adoption-report.mjs'
import {source} from './gallery.mjs'

const kind=process.argv[2] || 'timing'
if (!['timing','scale','gate','compare'].includes(kind)) throw Error('expected timing, scale, gate or compare')
const worker=fileURLToPath(new URL('./adoption-worker.mjs',import.meta.url))
const root=mkdtempSync(join(tmpdir(),'cork-adoption-'))
try {
  for (const name of ['default','batch']) build(source,{out:join(root,name),batch:name==='batch'})
  if (kind==='compare') {
    if (!process.argv[3]) throw Error('pass trusted baseline checkout')
    const previous=await import(pathToFileURL(resolve(process.argv[3],'lang/compiler/build.mjs')))
    previous.build(source,{out:join(root,'previous'),batch:true})
  }
  const runs=[]
  const modes=kind==='scale'?['js','default','fresh','batch']:['all']
  for (let trial=1;trial<=(kind==='compare'?6:3);trial++) {
    for (const size of kind==='scale'?[1000,10000,100000]:[0]) {
      for (const mode of modes) {
        const output=execFileSync(process.execPath,[worker,root,kind,mode,String(size),String(trial),process.argv[4] || 'forward'],{encoding:'utf8'})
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
