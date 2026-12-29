import { origins } from '../verify/summary.mjs'

// A closed subset of JSON Schema 2020-12, shared by writers and readers.
export const choice = words => ({enum:words.split(' ')})
export const count = {type:'integer',minimum:0,maximum:Number.MAX_SAFE_INTEGER}
export const text = {type:'string',minLength:1,maxLength:4096}
export const list = items => ({type:'array',items})
export const object = (properties,required=Object.keys(properties)) =>
  ({type:'object',properties,required,additionalProperties:false})
const pattern = pattern => ({type:'string',pattern:'^'+pattern+'$'})
export const hash = pattern('[a-f0-9]{64}')
export const uuid = pattern('[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}')
const bool = {type:'boolean'}
const version = pattern('v?[0-9]+[.][0-9]+[.][0-9]+(?:-[a-z]+[.][0-9]+)?')
export const codes = choice('COMMAND_ERROR SOURCE_ERROR TYPE_MISMATCH MISSING_EFFECT UNFILLED_HOLE UNKNOWN_DECLARATION PRIVATE_NAME MODULE_NOT_FOUND CALL_ARITY MISSING_SIGNATURE AMBIGUOUS_RECORD AMBIGUOUS_TYPE NON_EXHAUSTIVE IMPURE_CALLBACK BLOCK_ESCAPE SIGNATURE_SYNTAX UNEXPECTED_END MISSING_END DIVISOR ARGUMENT_LABEL UNKNOWN_FIELD UNKNOWN_NAME TYPED_FAILURE OTHER')
export const scale = choice('low medium high unknown')
export const prose = 'intended attempted observed expected workaround reproduction references improvement'.split(' ')
export const finding = object({
  category:choice('compiler language types library diagnostic docs discovery tooling performance boilerplate host misunderstanding positive prevented other'),
  ...Object.fromEntries(prose.map(k=>[k,text])),
  diagnostics:list(codes), attempts:count, impact:scale, confidence:scale,
  quality:choice('memory transcript reproduction test unknown'), retrospective:bool,
  behaviour:choice('met unmet unknown'), minutesLostEstimate:count,tokens:count,contextTokens:count,costMicros:count,
  topic:hash,helper:hash,workaroundKey:hash,related:list(uuid)
},['category'])
export const findingInput={...finding,properties:{...finding.properties,topic:text,helper:text,workaroundKey:text}}
export const constructs = choice('type match service provider needs fails attempt parallel race ensure foreign law test interface implement import Json Dict Date Number Text List Result Maybe Set Csv Url')
const identity = {id:uuid,session:uuid,project:hash,task:hash,agent:hash,complexity:scale,synthetic:bool,
  at:count,compiler:hash,version,node:version,platform:choice('linux darwin win32 other')}
const issue = object({code:codes,hint:bool,edit:bool})
export const event = {oneOf:[
  object({...identity,kind:choice('observed'),via:choice('cli mcp lsp'),operation:pattern('[a-zA-Z]{1,32}'),
    target:hash,status:count,ms:count,diagnostics:list(issue),
    checks:object({passed:count,builtinPassed:count,blocked:count,skipped:count}),
    usage:object({lines:count,features:list(constructs),snapshot:hash})
  },[...Object.keys(identity),'kind','via','operation','target','status','ms','diagnostics']),
  object({...identity,kind:choice('reported'),finding}),
  object({...identity,kind:choice('archive'),format:choice('markdown log tests session'),digest:hash,
    mentions:list(codes),passed:count,failed:count,sections:count},
    [...Object.keys(identity),'kind','format','digest','mentions'])
]}
export const bundle = object({schema:choice('cork.feedback/1'),reviewed:bool,events:list(event)})
// Preserve strict v1 readers and reject extensions falsely labelled as v1.
export const detailedEvent=structuredClone(event)
detailedEvent.oneOf[0].properties.checks.properties.byOrigin=object(Object.fromEntries(
  origins.map(name=>[name,object({passed:count,blocked:count,uncovered:count})])))
export const detailedBundle=object({schema:choice('cork.feedback/2'),reviewed:bool,events:list(detailedEvent)})
export function readBundle(x) {
  return validate(x?.schema==='cork.feedback/2'?detailedBundle:bundle,x)
}
export function validate(s,x,path='input') {
  const fail = ()=>{throw Error('Invalid '+path)}
  if (s.oneOf) {
    const branch=s.oneOf.find(b=>b.properties.kind.enum.includes(x?.kind))
    if (!branch) fail()
    return validate(branch,x,path)
  }
  if (s.enum) { if (!s.enum.includes(x)) fail() }
  else if (s.type==='object') {
    if (!x || typeof x!=='object' || Array.isArray(x)) fail()
    for (const k of s.required) if (!Object.hasOwn(x,k)) throw Error('Missing '+path+'.'+k)
    for (const k of Object.keys(x)) {
      if (!Object.hasOwn(s.properties,k)) fail()
      validate(s.properties[k],x[k],path+'.'+k)
    }
  } else if (s.type==='array') {
    if (!Array.isArray(x)) fail()
    x.forEach(item=>validate(s.items,item,path+'[]'))
  } else if (s.type==='integer') {
    if (!Number.isSafeInteger(x) || x<s.minimum || x>s.maximum) fail()
  } else if (typeof x!==s.type || x.length<s.minLength || x.length>s.maxLength ||
      s.pattern && !new RegExp(s.pattern).test(x)) fail()
  return x
}
