// A rollback that also throws must not take the place of the commit's exception.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from './build.mjs'

test('a throwing rollback keeps the commit exception',async t => {
  const dir = mkdtempSync(join(tmpdir(),'cork-rollback-'))
  t.after(() => rmSync(dir,{recursive:true,force:true}))
  writeFileSync(join(dir,'Ledger.crk'),`module Ledger export (save)
owns table counts : Int
transaction change(counts)
save : () -> Unit needs Database
save() = transaction change do counts.write(1, 7) end
`)
  build(join(dir,'Ledger.crk'))
  const load = name => import(pathToFileURL(join(dir,'out',name)))
  const [program,runtime] = await Promise.all([load('Ledger.js'),load('crk_runtime.js')])
  const store = runtime.simulatedStore()
  const fail = reason => () => { throw new Error(reason) }
  const adapter = {...store,begin:keys => ({...store.begin(keys),commit:fail('commit'),rollback:fail('rollback')})}
  const app = await program.start({Database:runtime.database(adapter)})
  t.after(() => app.stop())
  await assert.rejects(app.save(),error => error.name === 'CrkDefect' && error.cause.message === 'commit')
})
