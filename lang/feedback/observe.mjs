import { summarize,origins } from '../verify/summary.mjs'
import { fingerprint } from '../verify/identity.mjs'
import { explain } from '../checker/explain.mjs'
import { tokenize } from '../checker/source.mjs'
import { knownCommand } from '../project/help.mjs'
import { codes,constructs } from './schema.mjs'
import { save } from './store.mjs'

// Hooks are sinks only. Even a damaged store must never change a tool result.
function safe(fn) {
  return (...args)=>{ try { return fn(...args) } catch { /* best effort */ } }
}
const issue = d=>({code:codes.enum.includes(d.code)?d.code:'OTHER',hint:!!d.suggestion,edit:!!d.edit})
const target = value=>fingerprint(process.env.CORK_FEEDBACK_SESSION,process.cwd(),value)
export const interaction = safe((via,operation,key,status,problems=[],ms=0)=>{
  if (!process.env.CORK_FEEDBACK_SESSION) return
  save({kind:'observed',via,operation,target:target(key),status,ms:Math.round(ms),diagnostics:problems.map(issue)})
})

export async function observe(argv,output,run) {
  const started=performance.now()
  const command=knownCommand(argv[0]) ? (argv[0].startsWith('-')?'version':argv[0]) : 'other'
  const diagnostics=[], snapshots=[], features=new Set()
  let lines=0, checks
  const feedback={
    problem:safe(d=>diagnostics.push(issue(d))),
    error:safe((msg,error)=>diagnostics.push(issue({code:explain(msg,undefined,command,1,error).code}))),
    verify:safe((report,detailed)=>{
      checks??={passed:0,builtinPassed:0,blocked:0,skipped:0}
      if (detailed) {
        const {groups}=summarize([report])
        checks.byOrigin??=summarize([]).groups
        for (const name of origins) for (const [key,n] of Object.entries(groups[name]))
          checks.byOrigin[name][key]+=n
      }
      checks.skipped+=report.selection?.skipped?.length || 0
      for (const c of report.checks) {
        if (['Passed','Sampled','Exhaustive'].includes(c.status)) checks[c.builtin?'builtinPassed':'passed']++
        if (['Failed','Incomplete','Crashed','Timed out'].includes(c.status)) checks.blocked++
      }
    }),
    source:safe(source=>{
      snapshots.push(fingerprint(process.env.CORK_FEEDBACK_SESSION,source))
      lines+=source.split('\n').length
      for (const {text} of tokenize(source)) if (constructs.enum.includes(text)) features.add(text)
    })
  }
  const status=await run(argv,{feedback,log:s=>output.log(s),error:s=>output.error(s)})
  safe(()=>{
    const key=argv.slice(1).filter(a=>!['--json','--suggest','--fresh'].includes(a))
    save({kind:'observed',via:'cli',operation:command,target:target(key),status,
      ms:Math.round(performance.now()-started),diagnostics,...(checks && {checks}),
      ...(snapshots.length && {usage:{lines,features:[...features].sort(),snapshot:fingerprint(snapshots)}})})
  })()
  return status
}
