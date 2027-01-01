import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { explain } from './explain.mjs'

export const revisionOf = text => createHash('sha256').update(text).digest('hex')

// Structured reporters consume the error as a second argument. The console
// would print it, including its stack, checker node and source context.
export function reportError(output,message,error) {
  if (!error || output.error === console.error) output.error(message)
  else output.error(message,error)
}

export function diagnostic(message,file,command,status,error) {
  return explain(message,file,command,status,error,path=>readFileSync(path,'utf8'),revisionOf)
}
