import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

// Each revision runs in its own process because both define the same workflow.
const run = revision=>JSON.parse(execFileSync(process.execPath,
  [fileURLToPath(new URL('run.cjs',import.meta.url)),revision],
  {encoding:'utf8',env:{PATH:process.env.PATH},timeout:120000}).trim().split('\n').at(-1))

// Written from the issue, not from either version of the workflow.
for (const [revision,blob,recorded] of [
  ['before','6e74541cf74c043cc3539c3ae9cf244d702fbd23',[-10,-10]],
  ['after','772ceb00ee7ff3908a6cb7ddc883143cce5e0511',[-25,-10]]
]) test(`${revision} the fix, the interrupted refund is recorded as ${-recorded[0]}`,()=>{
  const seen = run(revision)
  assert.equal(seen.blob,blob)
  assert.equal(seen.interrupted,'order bookkeeping failed')
  assert.deepEqual(seen.afterInterruption,{provider:[25],refunds:[25],transactions:[]})
  assert.deepEqual(seen.provider,[25,10])
  assert.deepEqual(seen.refunds,[25,10])
  assert.deepEqual(seen.transactions,[['refund_1',recorded[0]],['refund_2',recorded[1]]])
})
