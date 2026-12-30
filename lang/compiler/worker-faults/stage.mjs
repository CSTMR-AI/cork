// Put a worker source beside the stand-in runtime, in a disposable directory.
import {copyFileSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
export const here=fileURLToPath(new URL('.',import.meta.url))
export function stage(worker=join(here,'../worker.mjs')) {
  const dir=mkdtempSync(join(tmpdir(),'cork-faults-'))
  writeFileSync(join(dir,'package.json'),'{"type":"module"}')
  copyFileSync(worker,join(dir,'crk_worker.js'))
  for (const name of ['crk_runtime.js','fixture.js']) copyFileSync(join(here,name),join(dir,name))
  return {dir,url:pathToFileURL(join(dir,'crk_worker.js')).href,remove:()=>rmSync(dir,{recursive:true,force:true})}
}
