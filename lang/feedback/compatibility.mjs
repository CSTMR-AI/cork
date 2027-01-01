import { choice,list,object,text,validate } from './schema.mjs'

const fields={
  class:choice('A B C D E'),impact:text,evidence:text,migration:text,rollback:text,regression:text
}
const stem='[a-z0-9-]+'
export const recordName=new RegExp('^'+stem+'[.]json$')
const reference={type:'string',pattern:'^'+stem+'[.]json#[1-9][0-9]*$'}
const section={type:'integer',minimum:1,maximum:Number.MAX_SAFE_INTEGER}
const impactFields={
  decision_sections:list(section),
  rejects_previously_accepted_programs:{type:'boolean'},
  changes_runtime_behaviour_of_accepted_programs:{type:'boolean'}
}
export const assessment=object({
  ...fields,decision:{type:'string',pattern:'^'+stem+'$'},supersedes:list(reference)
},Object.keys(fields))
// Keep the feedback proposal schema unchanged. Only repository assessments
// require structured impact fields after filling in historical defaults.
const record=object({...assessment.properties,...impactFields,notes:text},
  [...assessment.required,...Object.keys(impactFields)])

function nonempty(value) {
  for (const [key,field] of Object.entries(value)) {
    if (typeof field==='string' && !/[^\s\u2800\p{C}\p{M}\p{Default_Ignorable_Code_Point}]/u.test(field))
      throw Error('Empty compatibility field '+key)
  }
  return value
}

function checkAssessment(schema,value) {
  validate(schema,value,'compatibility')
  if (value.supersedes && !value.supersedes.length) throw Error('Empty supersedes')
  return nonempty(value)
}

export function assess(value) {
  return checkAssessment(assessment,value)
}

function distinctTargets(value) {
  if (value.supersedes && new Set(value.supersedes).size!==value.supersedes.length)
    throw Error('Duplicate supersedes target')
}

export function assessRecord(value) {
  checkAssessment(record,value)
  distinctTargets(value)
  if (new Set(value.decision_sections).size!==value.decision_sections.length)
    throw Error('Duplicate compatibility.decision_sections')
  return value
}

const decisionFields={
  class:choice('D E'),assessment:reference,section,
  affected_consumers:text,deprecation:text,migration:text,verification:text,rollback:text,
  approved_by:text,approved_at:text
}
export function checkDecision(value,approvers) {
  const schema=object({...decisionFields,isolation:text,supersedes:list(reference)},
    value?.class==='E' ? [...Object.keys(decisionFields),'isolation'] : Object.keys(decisionFields))
  nonempty(validate(schema,value,'decision'))
  if (value.supersedes && !value.supersedes.length) throw Error('Empty decision.supersedes')
  distinctTargets(value)
  if (!approvers.includes(value.approved_by)) throw Error('Invalid decision.approved_by')
  // Date.parse normalizes days past the end of a month. Check the local date
  // separately so an offset crossing midnight cannot affect this comparison.
  const date=value.approved_at.slice(0,10)
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?(Z|[+-]\d\d:\d\d)$/.test(value.approved_at) ||
      !Number.isFinite(Date.parse(value.approved_at)) || new Date(date).toISOString().slice(0,10)!==date)
    throw Error('Invalid decision.approved_at')
  return value
}
