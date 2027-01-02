// Nothing thrown may take the place of the commit's exception or stop the unwinding.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from './build.mjs'

async function ledger(t) {
  const dir = mkdtempSync(join(tmpdir(),'cork-rollback-'))
  t.after(() => rmSync(dir,{recursive:true,force:true}))
  writeFileSync(join(dir,'Ledger.crk'),`module Ledger export (save)
owns table counts : Int
transaction change(counts)
save : () -> Unit needs Database, Console
save() = ensure do
  ensure do
    transaction change do counts.write(1, 7) end
  cleanup status do
    Console.print("inner")
  end
cleanup status do
  Console.print("outer")
end
`)
  build(join(dir,'Ledger.crk'))
  const load = name => import(pathToFileURL(join(dir,'out',name)))
  return Promise.all([load('Ledger.js'),load('crk_runtime.js')])
}

const revoked = () => {
  const {proxy,revoke} = Proxy.revocable({},{})
  revoke()
  return proxy
}
const unreadable = () => { throw new Error('inspected') }
const thrown = {
  'an error':() => new Error('commit'),
  'a revoked proxy':revoked,
  'a proxy with no readable prototype':() => new Proxy({},{getPrototypeOf:unreadable}),
  'an unreadable message':() => Object.defineProperty(new Error(),'message',{get:unreadable}),
  'a message that is not text':() => ({message:{toString:unreadable}})
}

for (const [name,make] of Object.entries(thrown)) test('a commit that throws '+name,async t => {
  const [program,runtime] = await ledger(t)
  const store = runtime.simulatedStore(), cause = make(), seen = []
  let broken = true
  const adapter = {...store,begin:keys => {
    const open = store.begin(keys)
    return !broken ? open : {...open,
      commit:() => { throw cause },
      rollback:() => { seen.push('rollback'); open.rollback(); throw new Error('rollback') }}
  }}
  const app = await program.start({Database:runtime.database(adapter),Console:runtime.real_console},{print:line => seen.push(line)})
  t.after(() => app.stop())
  await assert.rejects(app.save(),error => error.name === 'CrkDefect' && Object.is(error.cause,cause))
  assert.deepEqual(seen,['rollback','inner','outer'])
  // The store takes the next transaction.
  broken = false
  assert.equal((await app.save()).tag,'Ok')
})

test('an asynchronous commit that rejects with a revoked proxy',async t => {
  const [program,runtime] = await ledger(t)
  const cause = revoked(), seen = []
  let broken = true
  const open = () => ({
    read:async () => undefined,write:async () => {},version:async () => 0,setVersion:async () => {},
    commit:async () => { if (broken) throw cause },
    rollback:async () => { seen.push('rollback'); throw new Error('rollback') }})
  const adapter = {...open(),begin:async () => open()}
  const app = await program.start({Database:runtime.asyncDatabase(adapter),Console:runtime.real_console},
    {print:line => seen.push(line)})
  t.after(() => app.stop())
  await assert.rejects(app.save(),error => error.name === 'CrkDefect' && Object.is(error.cause,cause))
  assert.deepEqual(seen,['rollback','inner','outer'])
  broken = false
  assert.equal((await app.save()).tag,'Ok')
})
