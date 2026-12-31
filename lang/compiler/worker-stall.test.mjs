// Calls made in the same turn as a cancellation, or while the worker never
// answers, or during close(), or from inside a callback.
// CORK_WORKER=FILE runs the same tests against another copy of worker.mjs.
import {execFile} from 'node:child_process'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {availableParallelism} from 'node:os'
import {fileURLToPath} from 'node:url'
import {cases} from './worker-faults/stall-case.mjs'

const script=fileURLToPath(new URL('worker-faults/stall-case.mjs',import.meta.url))
// A mistake here hangs or crashes Node, so each case has its own process.
test('worker calls around a stall',{concurrency:Math.min(8,availableParallelism())},async t=>{
  await Promise.all(Object.keys(cases).map(name=>t.test(name,async()=>{
    const {code,text}=await new Promise(done=>execFile(process.execPath,
      ['--expose-gc','--unhandled-rejections=strict',script,name],{timeout:30000},
      (error,stdout,stderr)=>done({code:error?error.code??error.signal:0,text:stdout+stderr})))
    assert.equal(code,0,text)
  })))
})
