// Fault cases that need their own process, because a mistake crashes or hangs Node.
// Run all 706 boundary cases with: node lang/compiler/worker-faults/boundary.mjs SEED
import {spawn} from 'node:child_process'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'

function run(script,...args) {
  return new Promise(resolve=>{
    const child=spawn(process.execPath,[fileURLToPath(new URL('worker-faults/'+script,import.meta.url)),...args])
    let text=''
    child.stdout.on('data',part=>text+=part)
    child.stderr.on('data',part=>text+=part)
    child.on('close',code=>resolve({code,text}))
  })
}
// Two fixed seeds, a fifth of the cases each.
for (const seed of ['1','20261231'])
  test('worker boundary faults, seed '+seed,async()=>{
    const {code,text}=await run('boundary.mjs',seed,'5')
    assert.equal(code,0,text)
    assert.match(text,/"passed": 142/)
  })
test('worker cancellation with real producers',async()=>{
  const {code,text}=await run('sources-case.mjs')
  assert.equal(code,0,text)
  assert.match(text,/"passed":58/)
})
