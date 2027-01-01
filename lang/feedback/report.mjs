import { fingerprint } from '../verify/identity.mjs'
import { origins } from '../verify/summary.mjs'
import { readBundle } from './schema.mjs'

const compare=(a,b)=>a<b?-1:a>b?1:0
export function merge(inputs) {
  const seen=new Map()
  for (const input of inputs) for (const row of readBundle(input).events) {
    const old=seen.get(row.id)
    if (old && fingerprint(old)!==fingerprint(row)) throw Error('Conflicting event '+row.id)
    seen.set(row.id,row)
  }
  return [...seen.values()].sort((a,b)=>a.at-b.at || compare(a.id,b.id))
}
function groups(rows,keys) {
  const all=new Map()
  for (const r of rows) for (const key of new Set(keys(r))) {
    if (!all.has(key)) all.set(key,[])
    all.get(key).push(r)
  }
  return [...all.entries()].sort(([a],[b])=>compare(a,b))
}
const unique=(rows,key)=>[...new Set(rows.map(x=>x[key]))].sort()
export function scope(rows) {
  return {events:rows.map(r=>r.id),projects:unique(rows,'project'),sessions:unique(rows,'session'),frequency:rows.length}
}
const sum=(rows,fn)=>rows.reduce((n,row)=>n+fn(row),0)
const compilation=r=>r.via==='cli' && ['check','build'].includes(r.operation) || r.via==='mcp' && r.operation==='check'
function summarize(rows) {
  const attempts=rows.filter(compilation)
  const verified=rows.filter(r=>r.checks)
  const measured=rows.filter(r=>r.usage)
  const lines=sum(measured,r=>r.usage.lines)
  return {...scope(rows),attempts:attempts.length,successes:attempts.filter(r=>!r.status).length,
    byOrigin:Object.fromEntries(origins.map(name=>[name,Object.fromEntries(['passed','blocked','uncovered']
      .map(k=>[k,sum(verified,r=>r.checks.byOrigin?.[name][k]??0)]))])),
    unclassifiedVerificationRuns:verified.filter(r=>!r.checks.byOrigin).length,
    checksPassed:sum(verified,r=>r.checks.passed),builtinPassed:sum(verified,r=>r.checks.builtinPassed),blocked:sum(verified,r=>r.checks.blocked),
    skipped:sum(verified,r=>r.checks.skipped),reportedMet:rows.filter(r=>r.finding?.behaviour==='met').length,
    reportedUnmet:rows.filter(r=>r.finding?.behaviour==='unmet').length,
    lineExposures:lines,diagnosticRunsPerKLineExposure:lines?1000*measured.filter(r=>r.diagnostics.length).length/lines:null,
    elapsedMs:sum(rows,r=>r.ms??0)}
}
function transitions(rows) {
  const last=new Map(), pairs=[]
  for (const row of rows) {
    if (!compilation(row) && row.operation!=='verify') continue
    const key=[row.session,row.compiler,row.via,row.operation,row.target].join('/')
    const prev=last.get(key)
    last.set(key,row)
    if (!prev || prev.at===row.at) continue
    const before=prev.diagnostics.map(d=>d.code), after=row.diagnostics.map(d=>d.code)
    if (!before.length && !prev.checks?.blocked) continue
    pairs.push({from:prev.id,to:row.id,offered:prev.diagnostics.filter(d=>d.hint||d.edit).map(d=>d.code),
      repeated:before.filter(c=>after.includes(c)),absent:before.filter(c=>!after.includes(c)),
      next:after,commandSucceeded:row.status===0,
      verificationRecovered:!!(prev.checks?.blocked && row.status===0 && row.checks?.passed && !row.checks.skipped)})
  }
  return pairs
}
export function report(inputs) {
  const all=merge(inputs)
  return {schema:'cork.report/1',basis:'derived',cohorts:groups(all,r=>[r.synthetic?'synthetic':'field']).map(([cohort,rows])=>{
    const observed=rows.filter(r=>r.kind==='observed')
    const strata=keys=>groups(rows,keys).map(([key,rs])=>({key,...summarize(rs)}))
    const diagnostics=groups(observed,r=>r.diagnostics.map(d=>d.code)).map(([code,rs])=>({
      code,...scope(rs),occurrences:sum(rs,r=>r.diagnostics.filter(d=>d.code===code).length),
      compilationExposure:observed.filter(compilation).length,affectedCompilations:rs.filter(compilation).length}))
    const findings=groups(rows,r=>r.finding?[r.finding.category,...['topic','helper','workaroundKey'].filter(k=>r.finding[k]).map(k=>k+'/'+r.finding[k])]:[])
      .map(([key,rs])=>({key,...scope(rs),highImpact:rs.filter(r=>r.finding.impact==='high').length,
        minutesLostEstimate:sum(rs,r=>r.finding.minutesLostEstimate??0),estimates:rs.filter(r=>r.finding.minutesLostEstimate!==undefined).length}))
      .sort((a,b)=>b.projects.length-a.projects.length || b.highImpact-a.highImpact || b.frequency-a.frequency)
    const pairs=transitions(observed)
    const byId=new Map(observed.map(r=>[r.id,r]))
    const sequences=groups(pairs,p=>[...new Set(byId.get(p.from).diagnostics.map(d=>
      [d.code,d.hint||d.edit?'suggested':'unassisted',p.commandSucceeded?'success':p.next.join('+')||'failed'].join('/')))])
      .map(([key,group])=>({key,...scope(group.map(p=>byId.get(p.from))),nextEvents:group.map(p=>p.to)}))
    return {cohort,...summarize(rows),diagnostics,findings,transitions:pairs,sequences,
      versions:strata(r=>r.kind!=='observed'?[]:[r.version+'/'+r.compiler+'/'+r.complexity]),
      tools:strata(r=>r.via?[r.via+'/'+r.operation]:[]),features:strata(r=>r.usage?.features??[]),
      tasks:strata(r=>[r.project+'/'+r.task+'/'+r.complexity]),agents:strata(r=>[r.agent]),
      archives:rows.filter(r=>r.kind==='archive').map(({id,format,digest,mentions,passed,failed,sections})=>({id,format,digest,mentions,passed,failed,sections}))}
  })}
}
export function render(result) {
  return result.cohorts.map(c=>[
    c.cohort+' · '+c.projects.length+' projects, '+c.sessions.length+' sessions, '+c.frequency+' events',
    'Check/build successes '+c.successes+'/'+c.attempts+' · non-builtin passes '+c.checksPassed+' · blocked '+c.blocked+' · skipped '+c.skipped,
    'Classified passes · '+origins.map(k=>k+' '+c.byOrigin[k].passed).join(', ')+' · runs without detail '+c.unclassifiedVerificationRuns,
    'Behaviour reported met '+c.reportedMet+' · unmet '+c.reportedUnmet,
    ...[...c.diagnostics,...c.findings,...c.sequences,...c.tools,...c.features,...c.versions].map(g=>
      (g.code??g.key)+' · '+g.frequency+' events across '+g.projects.length+' projects · '+g.events[0]),
    ...c.transitions.map(t=>t.from+' → '+t.to+' repeated ['+t.repeated+'] absent ['+t.absent+'] next success '+t.commandSucceeded),
    ...c.archives.map(a=>'Archived '+a.format+' '+a.id+' mentions ['+a.mentions+']')
  ].join('\n')).join('\n\n') || 'No evidence'
}
