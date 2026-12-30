// Pin this controller to one CPU with taskset. Both the synthetic load
// and benchmark children inherit the affinity mask. No external inputs.
import {fork,spawn} from 'node:child_process'
import {once} from 'node:events'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {availableParallelism} from 'node:os'

if(process.argv[2]==='--load' && process.send) {
  function pulse() {
    // Target half duty, 5 ms busy followed by a 5 ms timer.
    const end=performance.now()+5
    while(performance.now()<end) { /* deliberate bounded CPU contention */ }
    setTimeout(pulse,5)
  }
  process.on('disconnect',()=>process.exit())
  process.send('ready')
  pulse()
} else {
  assert.equal(availableParallelism(),1,'pin to a single CPU with taskset')
  const [base,current='.']=process.argv.slice(2)
  assert.ok(base,'pass trusted baseline checkout')
  const load=fork(fileURLToPath(import.meta.url),['--load'])
  try {
    await once(load,'message')
    const bench=spawn(process.execPath,[fileURLToPath(new URL('./worker-cost.mjs',import.meta.url)),
      base,'--attribute',current],{stdio:'inherit'})
    const [code]=await once(bench,'exit')
    assert.equal(load.exitCode,null,'load stopped before benchmark')
    assert.equal(code,0)
  } finally {
    if(load.connected) load.disconnect()
  }
}
