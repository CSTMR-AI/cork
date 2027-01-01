import { mkdirSync,mkdtempSync,readFileSync,writeFileSync,rmSync,copyFileSync,readdirSync } from 'node:fs'
import { join,resolve } from 'node:path'
import { fileURLToPath,pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { fingerprint } from '../../verify/identity.mjs'
import { validate,object,text,count,choice } from '../../feedback/schema.mjs'
const here=name=>fileURLToPath(new URL(name,import.meta.url))
const suite=resolve(process.env.CORK_TRIAL_SUITE||here('tasks.mjs'))
const {tasks}=await import(pathToFileURL(suite))
const cli=resolve(process.env.CORK_TRIAL_CLI||here('../../cork'))
const tsc=resolve(process.env.CORK_TRIAL_TSC||here('../../../node_modules/typescript/bin/tsc'))
const read=file=>JSON.parse(readFileSync(file,'utf8'))
const digest=file=>fingerprint(readFileSync(file,'utf8'))
const harness=fingerprint(digest(here('run.mjs')),digest(here('judge.mjs')))
const suiteId=digest(suite)
const [action,...args]=process.argv.slice(2)
function invoke(argv,cwd) {
  const start=performance.now()
  const r=spawnSync(process.execPath,argv,{cwd,encoding:'utf8',timeout:30000,
    env:{PATH:process.env.PATH,HOME:cwd,CI:'true'}})
  if (r.error && r.error.code!=='ETIMEDOUT') throw r.error
  if (process.env.DEBUG_TRIAL && r.status!==0) console.error(r.error,r.stderr,r.stdout)
  return {ok:r.status===0,ms:Math.round(performance.now()-start),output:r.stdout?.trim(),timeout:r.error?.code==='ETIMEDOUT'}
}
function prepare(dir,name,language,reference=false) {
  const task=tasks[name]
  if (!task || !['cork','ts'].includes(language)) throw Error('Unknown task or language')
  mkdirSync(dir)
  writeFileSync(join(dir,'TASK.md'),task.brief+'\n')
  const files=reference?task[language]:task.starters?{[language==='cork'?'Main.crk':'Main.ts']:task.starters[language]}:{}
  for (const [file,content] of Object.entries(files)) writeFileSync(join(dir,file),content)
}
function score(source,name,language) {
  const dir=mkdtempSync(join(tmpdir(),'cork-score-'))
  try {
    const snapshot=[]
    for (const file of readdirSync(source,{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:1)) {
      if (!file.isFile() || !file.name.endsWith(language==='cork'?'.crk':'.ts')) continue
      copyFileSync(join(source,file.name),join(dir,file.name))
      snapshot.push([file.name,digest(join(dir,file.name))])
    }
    writeFileSync(join(dir,'package.json'),'{"type":"module"}')
    const build=invoke(language==='cork'?[cli,'build','Main.crk','--out','out']:
      [tsc,'--strict','--noEmit','--target','es2022','--module','nodenext','--allowImportingTsExtensions','Main.ts'],dir)
    const judge=build.ok?invoke([here('judge.mjs'),suite,name,language,dir],dir):null
    return {snapshot:fingerprint(snapshot),compiled:build.ok,correct:judge?.ok===true && judge.output==='passed',buildMs:build.ms,
      judgeMs:judge?.ms??null,timeout:build.timeout||!!judge?.timeout}
  } finally { rmSync(dir,{recursive:true,force:true}) }
}
const required={trial:text,task:choice(Object.keys(tasks).join(' ')),language:choice('cork ts'),model:text,
  instructions:text,tools:text,timeBudgetMs:count,tokenBudget:count,elapsedMs:count}
const contract=object({...required,tokens:count,contextTokens:count,costMicros:count,toolCalls:count,compilerCalls:count,
  repairAttempts:count,firstWorkingMs:count,verifiedMs:count,defectsIntroduced:count,defectsPrevented:count,
  unnecessaryHostLines:count,maintainability:choice('low medium high')},Object.keys(required))
function trial(metadata,first,final) {
  const m=validate(contract,metadata)
  const v=invoke(m.language==='cork'?[cli,'version','--json']:[tsc,'--version'],tmpdir())
  if (!v.ok) throw Error('Compiler unavailable')
  const compilerVersion=m.language==='cork'?JSON.parse(v.output).version:v.output
  const compiler=m.language==='cork'?JSON.parse(v.output).compiler:v.output
  const initial=score(first,m.task,m.language), last=score(final,m.task,m.language)
  const withinBudget=m.tokens===undefined?null:m.elapsedMs<=m.timeBudgetMs && m.tokens<=m.tokenBudget
  return {schema:'cork.trial/1',harness,suiteId,node:process.version,compiler,compilerVersion,metadata:m,initial,last,
    withinBudget,success:withinBudget && last.correct}
}
function compare(files) {
  const groups=new Map(), ids=new Set()
  for (const file of files) {
    const r=read(file), m=validate(contract,r.metadata)
    if (r.schema!=='cork.trial/1' || r.suiteId!==suiteId || ids.has(m.trial)) throw Error('Invalid or duplicate trial')
    const within=m.tokens===undefined?null:m.elapsedMs<=m.timeBudgetMs && m.tokens<=m.tokenBudget
    if (r.withinBudget!==within || r.success!==(within && r.last.correct) ||
        [r.initial,r.last].some(x=>typeof x.correct!=='boolean' || typeof x.compiled!=='boolean'||x.correct&&!x.compiled))
      throw Error('Inconsistent trial')
    ids.add(m.trial)
    const key=JSON.stringify([m.task,m.timeBudgetMs,m.tokenBudget,r.harness,r.node,m.language,r.compiler,r.compilerVersion,m.tools,m.instructions,m.model])
    if (!groups.has(key)) groups.set(key,[])
    groups.get(key).push(r)
  }
  return [...groups].sort(([a],[b])=>a<b?-1:1).map(([key,rows])=>({
    condition:JSON.parse(key),trials:rows.map(r=>r.metadata.trial).sort(),n:rows.length,
    correctWithinBudget:rows.filter(r=>r.success).length,firstCompiled:rows.filter(r=>r.initial.compiled).length,
    firstCorrect:rows.filter(r=>r.initial.correct).length,regressions:rows.filter(r=>r.initial.correct&&!r.last.correct).length,
    missingBudgetData:rows.filter(r=>r.withinBudget===null).length,finalCorrect:rows.filter(r=>r.last.correct).length,
    totalTokens:rows.every(r=>r.metadata.tokens!==undefined)?rows.reduce((n,r)=>n+r.metadata.tokens,0):null,totalMs:rows.reduce((n,r)=>n+r.metadata.elapsedMs,0)
  }))
}
if (action==='prepare') prepare(...args.slice(0,3))
else if (action==='score') console.log(JSON.stringify(trial(read(args[0]),args[1],args[2]),null,2))
else if (action==='compare') console.log(JSON.stringify(compare(args),null,2))
else if (action==='controls') {
  const parent=mkdtempSync(join(tmpdir(),'cork-control-'))
  try {
    for (const name in tasks) for (const language of ['cork','ts']) {
      const dir=join(parent,name+language)
      prepare(dir,name,language,true)
      const result=score(dir,name,language)
      console.log(name,language,result)
      if (!result.correct) process.exitCode=1
      if (tasks[name].starters) {
        prepare(dir+'bad',name,language)
        const bad=score(dir+'bad',name,language)
        if (!bad.compiled || bad.correct) throw Error('Expected behaviour failure')
      }
    }
  } finally { rmSync(parent,{recursive:true,force:true}) }
} else throw Error('Use prepare DIR TASK cork|ts, controls, score META FIRST FINAL or compare TRIAL...')
