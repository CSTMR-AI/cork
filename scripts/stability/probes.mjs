// Fixed flat programs shared by the old pins and the breaking preview.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export async function previewProbes(dir,run,diagnostics,behaviour) {
  function source(name,text) {
    const file=join(dir,name+'.crk')
    writeFileSync(file,text+'\n')
    return file
  }
  source('Billing',`module Billing export (Secret, Tag(..), make, read)
opaque type Secret = { amount: Int }
type Tag do Secret end
make : Int -> Secret
make(n) = { amount: n }
read : Secret -> Int
read(x) = x.amount`)
  const caller=body=>source('Caller','import Billing\n'+body)
  await run(['check',caller('amount : () -> Int\namount() = Billing.read(Billing.make(42))')])
  for (const [key,body] of Object.entries({
    hiddenLiteral:'forge : () -> Billing.Secret\nforge() = { amount: 42 }',
    hiddenRead:'read : Billing.Secret -> Int\nread(x) = x.amount'
  })) {
    const result=await run(['check',caller(body),'--suggest'],[0,1])
    const issues=result.diagnostics.map(({code,line,column,message})=>[code,line,column,message])
    diagnostics[key]={status:result.status,issues}
  }

  const out=join(dir,'flat')
  const load=name=>import(pathToFileURL(join(out,name+'.js')))
  for (const name of ['A','B']) source(name,`module ${name} export (Charge, fixed)
service Charge do
  charge : Int -> Int
end
provider fixed : Charge do
  charge(x) = ${name==='A'?'x':'0 - x'}
end`)
  const services=source('Services',`module Services export (pay, refund)
import A
import B
pay : Int -> Int needs A.Charge
pay(x) = A.Charge.charge(x)
refund : Int -> Int needs B.Charge
refund(x) = B.Charge.charge(x)`)
  await run(['build',services,'--out',out])
  const {start}=await load('Services')
  const {fixed:a}=await load('A'),{fixed:b}=await load('B')
  const app=await start({'A.Charge':a,'B.Charge':b})
  try {
    assert.deepEqual(await app.pay(2),{tag:'Ok',args:[2n]})
    assert.deepEqual(await app.refund(2),{tag:'Ok',args:[-2n]})
  } finally { await app.stop() }
  for (const [key,supply] of Object.entries({
    shortA:{Charge:a,'B.Charge':b},shortB:{'A.Charge':a,Charge:b}
  })) {
    let mixed
    try { mixed=await start(supply) }
    catch (error) { behaviour[key]=[error.name,error.message]; continue }
    await mixed.stop()
    behaviour[key]='started'
  }

  const logger=source('Logger',`module Logger export (log)
log : () -> Int needs Console
log() = do
  Console.print("hello")
  42
end`)
  await run(['build',logger,'--out',out])
  const {real_console}=await load('crk_runtime')
  const {start:startLogger}=await load('Logger')
  const good=await startLogger({Console:real_console},{print(){}})
  try { assert.deepEqual(await good.log(),{tag:'Ok',args:[42n]}) }
  finally { await good.stop() }
  const broken=await startLogger({Console:real_console},{print(){throw null}})
  try {
    behaviour.throwNull=await broken.log().then(
      result=>['returned',result.tag,result.args.map(String)],
      error=>['rejected',error.name,{causeIsNull:error.cause===null}])
  } finally { await broken.stop() }
}
