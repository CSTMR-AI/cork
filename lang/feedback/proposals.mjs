import { assessment,assess } from './compatibility.mjs'
import { existsSync,mkdirSync,readdirSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { choice,list,object,text,uuid,validate } from './schema.mjs'
import { read,write } from './store.mjs'
import { merge,scope } from './report.mjs'

const slug={type:'string',pattern:'^[a-z][a-z0-9-]{1,63}$'}
const rank=choice('low medium high')
export const proposal=object({
  key:slug,problem:text,evidence:list(uuid),severity:rank,reproduction:text,workaround:text,
  layer:choice('instructions docs diagnostics tooling library compiler language'),
  hypothesis:text,solution:text,alternatives:text,compatibility:text,expected:text,
  acceptance:text,regression:text,related:list(slug),effort:rank,risk:rank,alignment:text
})
proposal.properties.assessment=assessment
const states={confirmed:['accepted','declined'],proposed:['confirmed','accepted','declined','duplicate'],accepted:['implemented','declined'],
  implemented:['verified','reopened'],verified:['reopened'],reopened:['accepted','declined']}
function history(dir,key) {
  validate(slug,key)
  const folder=join(dir,key)
  return readdirSync(folder).filter(f=>/^\d+\.json$/.test(f)).sort((a,b)=>parseInt(a)-parseInt(b))
    .map(f=>read(join(folder,f)))
}
export function backlog([action,dir,key,...rest]) {
  if (action==='propose') {
    const p=validate(proposal,read(key))
    if (p.assessment) assess(p.assessment)
    const rows=merge(rest.map(read)).filter(r=>p.evidence.includes(r.id))
    if (!rows.length || rows.length!==p.evidence.length || new Set(rows.map(r=>r.synthetic)).size!==1)
      throw Error('Expected unique evidence IDs from one cohort')
    mkdirSync(dir,{recursive:true,mode:0o700})
    const folder=join(dir,p.key)
    if (existsSync(folder)) throw Error('Existing proposal key. Review its history.')
    mkdirSync(folder,{mode:0o700})
    const entry={schema:'cork.proposal/1',id:randomUUID(),state:'proposed',at:Date.now(),
      proposal:p,scope:scope(rows),synthetic:rows[0].synthetic}
    write(join(folder,'0.json'),entry)
    return entry
  }
  if (action==='backlog') {
    if (key) return history(dir,key)
    return readdirSync(dir).sort().flatMap(k=>{
      if (!new RegExp(slug.pattern).test(k)) return []
      const h=history(dir,k)
      if (!h.length) return []
      const {scope,proposal,synthetic}=h[0]
      return [{key:k,state:h.at(-1).state,synthetic,compatibilityClass:proposal.assessment?.class??"unassessed",severity:proposal.severity,
        projects:scope.projects.length,frequency:scope.frequency,effort:proposal.effort,risk:proposal.risk}]
    }).sort((a,b)=>Number(a.synthetic)-Number(b.synthetic) ||
      rank.enum.indexOf(b.severity)-rank.enum.indexOf(a.severity) ||
      b.projects-a.projects || b.frequency-a.frequency || rank.enum.indexOf(a.effort)-rank.enum.indexOf(b.effort))
  }
  const h=history(dir,key)
  const [state,reason]=rest
  if (!states[h.at(-1).state]?.includes(state)) throw Error('Invalid transition')
  if (state==='duplicate' && (reason===key || !history(dir,reason).length)) throw Error('Expected canonical key')
  const change={state,at:Date.now(),reason:validate(text,reason)}
  write(join(dir,key,h.length+'.json'),change)
  return change
}
