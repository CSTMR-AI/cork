import { backlog,proposal } from './proposals.mjs'
import { readFileSync } from 'node:fs'
import { fingerprint } from '../verify/identity.mjs'
import { bundle,detailedBundle,readBundle,codes,findingInput,validate } from './schema.mjs'
import * as db from './store.mjs'
import { report,render,merge } from './report.mjs'

function record(value) {
  if (!value || typeof value!=='object') throw Error('Expected a finding object')
  if (/-----BEGIN .*PRIVATE KEY|Bearer +[a-z0-9._-]+|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}|(?:password|api[_-]?key|secret)\s*[:=]|(?:ghp_|github_pat_|AKIA|sk-)[a-z0-9_]{12,}/i.test(JSON.stringify(value)))
    throw Error('Remove sensitive data before recording')
  validate(findingInput,value)
  for (const key of ['topic','helper','workaroundKey']) if (Object.hasOwn(value,key)) {
    if (typeof value[key]!=='string' || !value[key].trim()) throw Error('Expected anonymous tag')
    value[key]=fingerprint(value[key].trim().toLowerCase())
  }
  return {id:db.save({kind:'reported',finding:value})}
}
function archive(format,file) {
  const raw=readFileSync(file,'utf8')
  const mentions=[...new Set(raw.match(/\b[A-Z_]+\b/g)?.filter(s=>codes.enum.includes(s)))]
  const data={kind:'archive',format,digest:fingerprint(raw),mentions}
  if (format==='markdown') data.sections=(raw.match(/^#{1,6} /gm)||[]).length
  if (format==='tests') {
    const result=JSON.parse(raw)
    const checks=result.checks??result.results?.flatMap(r=>r.checks)
    if (!Array.isArray(checks)) throw Error('Expected Cork verification JSON')
    data.passed=checks.filter(c=>['Passed','Exhaustive','Sampled'].includes(c.status)).length
    data.failed=checks.filter(c=>['Failed','Incomplete','Crashed','Timed out'].includes(c.status)).length
  }
  if (format==='session') JSON.parse(raw)
  const previous=db.local().find(x=>x.digest===data.digest && x.format===format)
  return {id:previous?.id??db.save(data),...data}
}
function execute([action,...args],json) {
  const [a,b]=args
  switch(action) {
    case 'schema': return {bundle,detailedBundle,finding:findingInput,proposal}
    case 'propose': case 'backlog': case 'advance': return backlog([action,...args])
    case 'start': {
      const names=args.filter(x=>x!=='--synthetic')
      if (names.length>5) break
      const [project,task,agent,complexity,days]=names
      const meta=db.start(project,task,agent,complexity,days,args.includes('--synthetic'))
      return json?meta:'export CORK_FEEDBACK_SESSION='+meta.session
    }
    case 'status': return process.env.CORK_FEEDBACK_SESSION?db.current():{active:false}
    case 'stop': db.stop(); return {active:false}
    case 'delete':
      if (args.length!==1) break
      db.erase(a); return {deleted:a}
    case 'prune': return db.prune()
    case 'inspect': return a?readBundle(db.read(a)):db.portable(db.local(),true)
    case 'record':
      if (json && !args.length) return record(db.read(0))
      if (a && args.length<=2) return record({category:a,...(b && {observed:b})})
      break
    case 'import':
      if (args.length===2) return archive(a,b)
      break
    case 'export': {
      if (!a || args.length>2 || b && b!=='--reviewed') break
      const data=db.portable(db.local(),b==='--reviewed')
      db.write(a,data)
      return {events:data.events.length,reviewed:data.reviewed}
    }
    case 'combine': {
      if (!b) break
      const data=db.portable(merge(args.slice(1).map(db.read)))
      db.write(a,data)
      return {events:data.events.length}
    }
    case 'report': {
      const result=report(args.length?args.map(db.read):[db.portable(db.local())])
      return json?result:render(result)
    }
    case 'connect': case 'connection': case 'enable': case 'disable':
    case 'preview': case 'submit': case 'review': case 'pending': case 'sync':
    case 'purge': case 'retry': case 'history': case 'withdraw': case 'receipt':
    case 'inbox': case 'policy': case 'demo':
      return import('./exchange.mjs').then(m=>m.exchange([action,...args],json))
    default: break
  }
  throw Error('Use cork help feedback')
}
export async function feedbackCli(argv,output) {
  const json=argv.includes('--json')
  try {
    const result=await execute(argv.filter(a=>a!=='--json'),json)
    output.log(typeof result==='string'?result:JSON.stringify(result,null,2))
    return 0
  } catch(e) {
    const error=e instanceof SyntaxError?'Malformed JSON':e.code?'Storage unavailable ('+e.code+')':e.message
    if (json) output.log(JSON.stringify({ok:false,error}))
    else output.error(error)
    return 2
  }
}
