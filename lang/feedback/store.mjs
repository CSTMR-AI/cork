import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { mkdirSync,readFileSync,writeFileSync,renameSync,readdirSync,rmSync,existsSync } from 'node:fs'
import { compilerRevision,fingerprint } from '../verify/identity.mjs'
import pkg from '../../package.json' with {type:'json'}
import { uuid,validate,scale,readBundle,detailedEvent,prose } from './schema.mjs'

export const root = ()=>resolve(process.env.CORK_FEEDBACK_HOME || join(homedir(),'.cork','feedback-v1'))
const directory = id=>join(root(),validate(uuid,id,'session'))
export const read = file=>JSON.parse(readFileSync(file,'utf8'))
export const write = (file,x)=>writeFileSync(file,JSON.stringify(x,null,2)+'\n',{flag:'wx',mode:0o600})
export function append(dir,x) {
  const tmp=join(dir,randomUUID()+'.tmp')
  write(tmp,x)
  renameSync(tmp,join(dir,x.id+'.json'))
}
export function start(project,task,agent='unknown',complexity='unknown',days='30',synthetic=false) {
  if (!project || !task || !Number.isInteger(+days) || +days<1 || +days>3650) throw Error('Expected PROJECT TASK [AGENT COMPLEXITY DAYS]')
  const session=randomUUID(), dir=directory(session)
  const meta={session,project:fingerprint(project),task:fingerprint(task),agent:fingerprint(agent),
    complexity:validate(scale,complexity),synthetic,expires:Date.now()+Number(days)*86400000}
  mkdirSync(dir,{recursive:true,mode:0o700})
  write(join(dir,'meta'),meta)
  return meta
}
export function current(id=process.env.CORK_FEEDBACK_SESSION) {
  const dir=directory(id), meta=read(join(dir,'meta'))
  if (meta.session!==id) throw Error('Invalid session metadata')
  return {...meta,active:meta.expires>Date.now() && !existsSync(join(dir,'stop'))}
}
export function stop() { write(join(directory(current().session),'stop'),Date.now()) }
export function erase(id) {
  if (current(id).session!==id) throw Error('Invalid session')
  rmSync(directory(id),{recursive:true})
}
export function prune() {
  let deleted=0
  if (existsSync(root())) for (const id of readdirSync(root())) {
    if (new RegExp(uuid.pattern).test(id) && current(id).expires<=Date.now()) { erase(id); deleted++ }
  }
  return {deleted}
}
let compiler
export function save(data) {
  const {active,expires,...meta}=current()
  if (!active) throw Error('Session stopped or expired')
  const row={...meta,id:randomUUID(),at:Date.now(),compiler:compiler??=compilerRevision(),
    version:pkg.version,node:process.version,platform:['linux','darwin','win32'].includes(process.platform)?process.platform:'other',...data}
  append(directory(meta.session),validate(detailedEvent,row))
  return row.id
}
export function portable(events,reviewed=false) {
  const rows=structuredClone(events)
  if (!reviewed) for (const row of rows) if (row.finding) for (const field of prose) delete row.finding[field]
  const schema=rows.some(r=>r.checks?.byOrigin)?'cork.feedback/2':'cork.feedback/1'
  return readBundle({schema,reviewed,events:rows})
}
export function local(id) {
  const dir=directory(current(id).session)
  return readdirSync(dir).filter(f=>f.endsWith('.json')).sort().map(f=>validate(detailedEvent,read(join(dir,f))))
}
