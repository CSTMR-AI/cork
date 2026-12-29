// A deliberately separate contract. Never spread a private event into a payload.
import {choice,codes,constructs,object,scale,uuid,validate,finding} from './schema.mjs'
import {merge,report} from './report.mjs'
import {fingerprint} from '../verify/identity.mjs'

const count={type:'integer',minimum:0,maximum:1_000_000_000}
const sparse=(names,schema=count)=>object(Object.fromEntries(names.map(k=>[k,schema])),[])
export const topics=choice('binding timing unicode units ordering forbidden extra-event identity coverage selection diagnostics performance library other')
const category=finding.properties.category
const metrics=object({
  attempts:count,successes:count,verify:count,failedVerify:count,unclassified:count,
  blocked:count,skipped:count,uncovered:count,otherUncovered:count,
  tools:object({cli:count,mcp:count,lsp:count}),features:sparse(constructs.enum),
  durations:object({under100:count,under1000:count,under10000:count,long:count}),
  diagnostics:sparse(codes.enum,object({affected:count,repeated:count,nextSuccess:count})),
  categories:sparse(category.enum),unmet:count
})
const common={
  schema:choice('cork.contribution/1'),id:uuid,synthetic:{type:'boolean'},
  version:{type:'string',pattern:'^[0-9]{1,4}\\.[0-9]{1,4}\\.[0-9]{1,4}(-preview\\.[0-9]{1,4})?$'},
  complexity:scale
}
function envelope(kind,data) {
  const shape=object({...common,kind:choice(kind),data})
  shape.properties.project=uuid
  return shape
}
export const contribution={oneOf:[
  envelope('statistics',metrics),
  envelope('finding',object({topic:topics,category,impact:scale,confidence:scale,quality:finding.properties.quality}))
]}
export const policyId=fingerprint(contribution,'closed sessions, local only, statistics v1')
export function checkContribution(row) {
  validate(contribution,row)
  if (row.kind==='statistics') {
    const d=row.data
    const total=counts=>Object.values(counts).reduce((a,b)=>a+b,0)
    if (d.successes>d.attempts || d.failedVerify>d.verify || d.unclassified>d.verify ||
        d.otherUncovered>d.uncovered || total(d.tools)!==total(d.durations) ||
        d.attempts+d.verify>total(d.tools) || d.unmet>total(d.categories) ||
        Object.values(d.diagnostics).some(v=>v.affected>d.attempts || v.nextSuccess>v.affected || v.repeated>v.affected))
      throw Error('Inconsistent statistics')
  }
  return row
}
export function reduceBundle(bundle,id,project,review) {
  const rows=merge([bundle]).filter(r=>r.kind!=='archive')
  const first=rows[0]
  if (!first || rows.some(r=>['session','version','compiler','synthetic','complexity','project'].some(k=>r[k]!==first[k])))
    throw Error('Expected one nonempty session and compiler')
  const base={schema:'cork.contribution/1',id,synthetic:first.synthetic,version:first.version,
    complexity:first.complexity,...(project && {project})}
  if (review) {
    const f=rows.find(r=>r.id===review.event)?.finding
    if (!f || f.retrospective) throw Error('Select one current finding')
    return checkContribution({...base,kind:'finding',data:{topic:review.topic,category:f.category,
      impact:f.impact??'unknown',confidence:f.confidence??'unknown',quality:f.quality??'unknown'}})
  }
  const current=rows.filter(r=>!r.finding?.retrospective)
  if (!current.length) throw Error('No current observations')
  const [c]=report([{...bundle,events:current}]).cohorts
  const data={attempts:c.attempts,successes:c.successes,verify:0,failedVerify:0,
    unclassified:c.unclassifiedVerificationRuns,blocked:c.blocked,skipped:c.skipped,
    uncovered:Object.values(c.byOrigin).reduce((n,g)=>n+g.uncovered,0),otherUncovered:c.byOrigin.other.uncovered,
    tools:{cli:0,mcp:0,lsp:0},features:{},durations:{under100:0,under1000:0,under10000:0,long:0},
    diagnostics:{},categories:{},unmet:c.reportedUnmet}
  for (const r of current) {
    if (r.finding) {
      const k=r.finding.category
      data.categories[k]=(data.categories[k]??0)+1
      continue
    }
    data.tools[r.via]++
    data.durations[r.ms<100?'under100':r.ms<1000?'under1000':r.ms<10000?'under10000':'long']++
    if (r.checks) { data.verify++; if (r.status) data.failedVerify++ }
    for (const k of new Set(r.usage?.features)) data.features[k]=(data.features[k]??0)+1
  }
  const compiled=new Map(current.filter(r=>r.kind==='observed' &&
    (r.via==='cli' && ['check','build'].includes(r.operation) || r.via==='mcp' && r.operation==='check')).map(r=>[r.id,r]))
  for (const d of c.diagnostics) if (d.affectedCompilations) {
    const pairs=c.transitions.filter(t=>compiled.has(t.from) && d.events.includes(t.from))
    data.diagnostics[d.code]={affected:d.affectedCompilations,
      repeated:pairs.filter(t=>t.repeated.includes(d.code)).length,nextSuccess:pairs.filter(t=>t.commandSucceeded).length}
  }
  return checkContribution({...base,kind:'statistics',data})
}
