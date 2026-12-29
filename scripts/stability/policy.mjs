import { assess } from '../../lang/feedback/compatibility.mjs'
import { execFileSync } from 'node:child_process'
import { readFileSync,readdirSync } from 'node:fs'
import { join } from 'node:path'

const records='scripts/stability/changes/'
const baseline='scripts/stability/baselines/'
export function reviewDiff(added,modified) {
  for (const path of modified) {
    if (path.startsWith(baseline) || path.startsWith(records) || path==='scripts/stability/Adapter.crk')
      throw Error('Protected history changed: '+path)
  }
  const surfaces=[...added,...modified].filter(p=>/^(lang\/|site\/|package\.json$|docs\/|AGENTS.md$)/.test(p))
  if (surfaces.length && !added.some(p=>p.startsWith(records) && /^[a-z0-9-]+\.json$/.test(p.slice(records.length))))
    throw Error('Add a compatibility record for '+surfaces[0])
}

export function reviewRecords(rows) {
  if (!Array.isArray(rows) || !rows.length) throw Error('Expected compatibility assessments')
  for (const row of rows) {
    const {class:level}=assess(row)
    if (level==='D'||level==='E') throw Error('Incompatible change requires a separate migration and support decision')
  }
}
export function policy(root,base) {
  if (base) {
    if (!/^[a-f0-9]{40}$/.test(base)) throw Error('Expected full base commit')
    const paths=filter=>execFileSync('git',['diff','--no-renames','--name-only','-z','--diff-filter='+filter,base,'HEAD','--'],
      {cwd:root,encoding:'utf8'}).split('\0').filter(Boolean)
    reviewDiff(paths('A'),paths('a'))
  }
  const files=readdirSync(join(root,records)).filter(f=>f.endsWith('.json')).sort()
  if (!files.length) throw Error('Missing compatibility assessments')
  for (const file of files) reviewRecords(JSON.parse(readFileSync(join(root,records,file),'utf8')))
  return files
}
