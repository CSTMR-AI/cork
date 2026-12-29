import { choice,object,text,validate } from './schema.mjs'

export const assessment=object({
  class:choice('A B C D E'),impact:text,evidence:text,migration:text,rollback:text,regression:text
})
export function assess(value) {
  validate(assessment,value,'compatibility')
  for (const key of Object.keys(value)) {
    if (!value[key].trim()) throw Error('Empty compatibility field '+key)
  }
  return value
}
