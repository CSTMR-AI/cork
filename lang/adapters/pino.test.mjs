import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import pino from 'pino'
import { build } from '../compiler/build.mjs'
import { pino_sink } from './pino.mjs'

const program = `module Billing export (refund)
import Logging (Log, Level(..), Field(..))
refund : (Int, Text) -> Unit needs Log
refund(id, card) = do
  Log.write(Warning, "refunded", [IntField("order", id), Sensitive("card", card), TextField("msg", "x"), TextField("__proto__", "y")])
  Log.write(Debug, "done", [])
end
`

test('pino receives levels and fields, and redacted values stay out of its output',async t => {
  const dir = mkdtempSync(join(tmpdir(),'cork-pino-'))
  t.after(() => rmSync(dir,{recursive:true,force:true}))
  writeFileSync(join(dir,'Billing.crk'),program)
  build(join(dir,'Billing.crk'),{out:join(dir,'out')})
  const {start} = await import(pathToFileURL(join(dir,'out','Billing.js')))
  const {log_sink} = await import(pathToFileURL(join(dir,'out','crk_runtime.js')))
  let output = ''
  const logger = pino({level:'debug',base:null,timestamp:false},{write:s => { output += s }})
  const app = await start({Log:log_sink(pino_sink(logger))})
  t.after(() => app.stop())
  await app.refund(9007199254740993n,'4111 1111 1111 1111')
  assert.ok(!output.includes('4111'))
  const lines = output.trim().split('\n').map(line => JSON.parse(line))
  assert.deepEqual(lines,[
    JSON.parse('{"level":40,"module":"Billing","fields":{"order":"9007199254740993","card":"[redacted]","msg":"x","__proto__":"y"},"msg":"refunded"}'),
    {level:20,module:'Billing',fields:{},msg:'done'}
  ])
})

test('a value that is not a logger is refused',() => {
  assert.throws(() => pino_sink({}),TypeError)
})

test('a repeated field name keeps every value in order',() => {
  const seen = []
  const take = entry => seen.push(entry)
  pino_sink({debug:take,info:take,warn:take,error:take})({level:'info',module:'M',message:'m',
    fields:[{name:'id',value:1n},{name:'one',value:'a'},{name:'id',value:'two'},{name:'id',value:true}]})
  assert.deepEqual(seen[0].fields,{id:['1','two',true],one:'a'})
})
