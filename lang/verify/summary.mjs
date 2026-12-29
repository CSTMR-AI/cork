// Count executions, never generated cases, unique behaviours or branch coverage.
export const origins = ['example','law','contract','derived','library','builtin','other']
export const positive = new Set(['Passed','Sampled','Exhaustive'])
export function origin(job,standardDirectory) {
  if (job.builtin) return 'builtin'
  if (job.missingContract) return 'contract'
  if (job.warning) return 'other'
  if (job.sites?.[0]?.file?.startsWith(standardDirectory)) return 'library'
  if (job.example) return 'example'
  if (job.declaration) return job.declaration.kind==='contract' ? 'contract' : 'law'
  return 'derived'
}
export function summarize(reports) {
  const groups=Object.fromEntries(origins.map(k=>[k,{passed:0,blocked:0,uncovered:0}]))
  let skipped=0
  for (const report of reports) {
    skipped+=report.selection?.skipped?.length ?? 0
    for (const c of report.checks) {
      const bucket=positive.has(c.status)?'passed':c.status==='Not covered'?'uncovered':'blocked'
      groups[c.origin??'other'][bucket]++
    }
  }
  return {schema:'cork.verification/1',groups,skipped,behaviour:'unassessed',branchCoverage:null}
}
export function printSummary(report,output) {
  for (const c of report.checks) if (!positive.has(c.status)) {
    output.log(c.status+'  '+c.name+(c.reason?' · '+c.reason:''))
    if (c.location) output.log('  '+c.location.file+':'+c.location.line+':'+c.location.column)
    if (c.replay) output.log('  cork replay '+c.replay)
  }
  const {groups,skipped}=report.summary
  for (const [name,{passed,blocked,uncovered}] of Object.entries(groups)) {
    if (passed+blocked+uncovered || name==='example')
      output.log(name+' · '+passed+' passed, '+blocked+' blocking, '+uncovered+' uncovered')
  }
  output.log(skipped+' skipped · behaviour and branch coverage unassessed')
}
