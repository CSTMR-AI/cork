import { choice,list,object,text,validate } from './schema.mjs'

const fields={
  class:choice('A B C D E'),impact:text,evidence:text,migration:text,rollback:text,regression:text
}
const reference={type:'string',pattern:'^[a-z0-9-]+[.]json#[1-9][0-9]*$'}
export const assessment=object({
  ...fields,decision:{type:'string',pattern:'^[a-z0-9-]+$'},supersedes:list(reference)
},Object.keys(fields))

function nonempty(value) {
  for (const [key,field] of Object.entries(value)) {
    if (typeof field==='string' && !field.trim()) throw Error('Empty compatibility field '+key)
  }
  return value
}

export function assess(value) {
  validate(assessment,value,'compatibility')
  if (value.supersedes && !value.supersedes.length) throw Error('Empty supersedes')
  return nonempty(value)
}

const decisionFields={
  class:choice('D E'),assessment:reference,section:{type:'integer',minimum:1,maximum:Number.MAX_SAFE_INTEGER},
  affected_consumers:text,deprecation:text,migration:text,verification:text,rollback:text,
  approved_by:text,approved_at:text
}
export function checkDecision(value) {
  const schema=object({...decisionFields,isolation:text},
    value?.class==='E' ? [...Object.keys(decisionFields),'isolation'] : Object.keys(decisionFields))
  nonempty(validate(schema,value,'decision'))
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?(Z|[+-]\d\d:\d\d)$/.test(value.approved_at) ||
      !Number.isFinite(Date.parse(value.approved_at))) throw Error('Invalid decision.approved_at')
  return value
}
