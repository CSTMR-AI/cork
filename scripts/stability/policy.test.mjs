import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { compare } from './contract.mjs'
import { reviewDiff,reviewRecords } from './policy.mjs'
const base=JSON.parse(readFileSync(new URL('baselines/ce0e59f.json',import.meta.url)))
test('removing a contract, changing a wire value or renumbering diagnostics blocks compatibility',()=>{
  for (const section of Object.keys(base.contracts)) {
    const bad=structuredClone(base)
    delete bad.contracts[section][Object.keys(bad.contracts[section])[0]]
    assert.equal(compare(base,bad).ok,false,section)
  }
  const newer=structuredClone(base)
  newer.contracts.library['Extra.new']='() -> Int'
  assert.equal(compare(base,newer).ok,true)
  newer.contracts.behaviour.values[0][0]='Accept'
  newer.contracts.diagnostics.mismatch[0]='SOURCE_ERROR'
  assert.equal(compare(base,newer).differences.length,2)
})
test('history is append-only and compatible releases need evidence and migration notes',()=>{
  const record='scripts/stability/changes/addition.json'
  reviewDiff([record],['lang/verify/cli.mjs'])
  assert.throws(()=>reviewDiff([],['lang/compiler/cli.mjs']))
  assert.throws(()=>reviewDiff([],['site/home.mjs']))
  assert.throws(()=>reviewDiff([record],['scripts/stability/baselines/ce0e59f.json']))
  assert.throws(()=>reviewDiff([], [record]))
  const [row]=JSON.parse(readFileSync(new URL('changes/cycle-01.json',import.meta.url)))
  reviewRecords([row])
  for (const level of ['D','E','X']) assert.throws(()=>reviewRecords([{...row,class:level}]))
  assert.throws(()=>reviewRecords([{...row,migration:' '}]))
})
