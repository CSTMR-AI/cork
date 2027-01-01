// Exercise the same frozen input against any trusted source checkout, offline.
// Only semantic observations are gated. Generated implementation bytes can vary.
import { mkdtempSync,copyFileSync,readFileSync,writeFileSync,rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import history from './history.json' with {type:'json'}
import { previewProbes } from './probes.mjs'

const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
export async function capture(root) {
  const load=file=>import(pathToFileURL(join(root,file)))
  const {cli}=await load('lang/compiler/cli.mjs')
  const {tools}=await load('lang/agent/tools.mjs')
  const {catalog,commandInfo}=await load('lang/project/help.mjs')
  const dir=mkdtempSync(join(tmpdir(),'cork-compat-'))
  const file=join(dir,'Adapter.crk'), out=join(dir,'out')
  async function run(args,expected=0) {
    const lines=[]
    const status=await cli([...args,'--json'],{log:s=>lines.push(s),error:assert.fail})
    const result=JSON.parse(lines[0])
    assert.equal(result.status,status,args[0])
    assert.ok([].concat(expected).includes(status),args[0]+' exit '+status+' '+JSON.stringify(result.diagnostics))
    return result
  }
  try {
    const {version,compiler,draft}=await run(['version'])
    const bin=JSON.parse(readFileSync(join(root,'package.json'))).bin
    const commands={},library={},mcp={},diagnostics={}
    for (const {name,execution} of catalog) {
      commands[name]=execution
      for (const flag of Object.keys(commandInfo(name).options)) commands[name+' '+flag]=true
    }
    for (const m of (await run(['library'])).modules) {
      for (const f of m.exports)
        library[f.name]=JSON.stringify([f.type,f.parameters.map(p=>[p.label,p.block]),f.needs,f.fails,f.given])
      for (const t of m.types) if (t.exported) library[t.name+'#type']=[t.kind,t.opaque]
    }
    for (const t of tools) mcp[t.name]=hash(JSON.parse(JSON.stringify(t.inputSchema,(k,v)=>k==='description'?undefined:v)))
    for (const [name,source] of Object.entries({
      mismatch:'f : Int -> Int\nf(n) = "wrong"',
      name:'f : Int -> Int\nf(n) = unknowable(n)',
      signature:'double(n) = n + n',
      effect:'main : () -> Unit\nmain() = Clock.wait(seconds(1))',
      pattern:'f : Bool -> Bool\nf(true) = false',
      hole:'f : Int -> Int\nf(n) = ?missing'
    })) {
      writeFileSync(file,source+'\n')
      const issue=(await run(['check',file,'--suggest'],1)).diagnostics[0]
      diagnostics[name]=[issue.code,issue.line,issue.column]
    }
    copyFileSync(new URL('Adapter.crk',import.meta.url),file)
    await run(['check',file])
    const verified=await run(['verify',file,'--all','--fresh'])
    await run(['build',file,'--out',out])
    const api=await import(pathToFileURL(join(out,'Adapter.js')))
    const {real_js,unwrap}=await import(pathToFileURL(join(out,'crk_runtime.js')))
    const calls=[],values=[]
    const app=await api.start({Js:real_js},{host:{ledger:{save:(n,signal)=>{
      calls.push([typeof n,String(n),signal.aborted])
      return n+1n
    }}}})
    try {
      for (const n of [-1n,0n,1n,9007199254740993n]) {
        const decision=api.decide(n)
        const value=unwrap(await app.execute(decision))
        values.push([decision.tag,decision.args.map(String),typeof value,String(value)])
      }
    } finally { await app.stop() }
    const behaviour={calls,values,checks:verified.checks.filter(c=>!c.builtin).map(c=>[c.name,c.status])}
    await previewProbes(dir,run,diagnostics,behaviour)
    const boundary={exports:Object.keys(api).filter(k=>!k.startsWith('__')).sort(),
      declarations:hash(readFileSync(join(out,'Adapter.d.ts'),'utf8').replaceAll('\r\n','\n'))}
    return {schema:'cork.compatibility/1',version,compiler,contracts:{
      package:{...bin,draft},commands,library,mcp,diagnostics,behaviour,boundary}}
  } finally { rmSync(dir,{recursive:true,force:true}) }
}

export function compare(base,current) {
  assert.equal(base.schema,'cork.compatibility/1')
  assert.equal(current.schema,base.schema)
  const differences=[],additions=[]
  let checked=0
  for (const surface of ['package','commands','library','mcp','diagnostics','behaviour','boundary']) {
    const expected=base.contracts[surface], actual=current.contracts[surface]
    assert.ok(Object.keys(expected).length,'Empty contract '+surface)
    for (const [key,value] of Object.entries(expected)) {
      checked++
      if (JSON.stringify(value)!==JSON.stringify(actual[key])) differences.push({surface,key,expected:value,actual:actual[key]??null})
    }
    for (const key of Object.keys(actual)) if (!Object.hasOwn(expected,key)) additions.push({surface,key})
  }
  return {baseline:base.compiler,checked,differences,additions,ok:differences.length===0}
}

// A failed check or startup rejects a program. Once started, even a rejected
// Promise is a runtime outcome. Keep this separate from exact contract checks.
export function probeMinimums(base,current) {
  const extra=Object.values(history.pins).includes(base.compiler) ? history.observations : {}
  const changes=[]
  for (const surface of ['diagnostics','behaviour']) {
    const expected={...extra[surface],...base.contracts[surface]}
    for (const [key,before] of Object.entries(expected)) {
      const probe=surface+'.'+key
      const after=current.contracts[surface][key]
      assert.notEqual(after,undefined,'Missing probe '+probe)
      if (isDeepStrictEqual(before,after)) continue
      if (surface==='diagnostics') {
        if (before.status===0 && after.status!==0) changes.push({probe,minimum:'D'})
      } else if (key==='shortA' || key==='shortB') {
        if (before==='started') changes.push({probe,minimum:'D'})
      } else {
        changes.push({probe,minimum:'E'})
      }
    }
  }
  return changes
}
