import { readFileSync,readdirSync,writeFileSync } from 'node:fs'
import { join,resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import history from './history.json' with {type:'json'}
import { capture,compare,probeMinimums } from './contract.mjs'
import { policy } from './policy.mjs'

const root=fileURLToPath(new URL('../../',import.meta.url))
const args=process.argv.slice(2)
delete process.env.CORK_FEEDBACK_SESSION
if (args[0]==='--capture' && args.length===3) {
  const snapshot=await capture(resolve(args[1]))
  writeFileSync(args[2],JSON.stringify(snapshot,null,2)+'\n',{flag:'wx'})
} else {
  if (args.length && !(args.length===2 && args[0]==='--base'))
    throw Error('Use check.mjs [--base FULL_SHA] or --capture TRUSTED_CHECKOUT NEW_FILE')
  const folder=join(root,'scripts/stability/baselines')
  const names=readdirSync(folder).filter(f=>f.endsWith('.json')).sort()
  for (const required of ['5750611.json','ce0e59f.json','bcf8df0.json']) {
    if (!names.includes(required)) throw Error('Missing compatibility baseline '+required)
  }
  const candidate=await capture(root)
  const results=names.map(name=>{
    const base=JSON.parse(readFileSync(join(folder,name)))
    if (history.pins[name] && history.pins[name]!==base.compiler) throw Error('Wrong probe pin '+name)
    return {name,...compare(base,candidate),probes:probeMinimums(base,candidate)}
  })
  const records=policy(root,args[1],results.flatMap(result=>result.probes))
  const ok=results.every(r=>r.ok)
  console.log(JSON.stringify({schema:'cork.stability/1',ok,compiler:candidate.compiler,node:process.version,records,results},null,2))
  if (!ok) process.exitCode=1
}
