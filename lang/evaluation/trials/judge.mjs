// Run in a disposable offline sandbox. Candidate modules are executable code.
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'
import assert from 'node:assert/strict'
const [suite,name,language,dir]=process.argv.slice(2)
const {tasks}=await import(pathToFileURL(suite))
const load=file=>import(pathToFileURL(join(dir,file)))
const app=await load(language==='cork'?'out/Main.js':'Main.ts')
const task=tasks[name]
assert.ok(task.cases.length>0)
for (const row of task.cases) {
  const args=row.slice(0,-1), expected=row.at(-1)
  if (name==='quote') {
    const [sku,n]=args, calls=[]
    async function lookup(key) { calls.push(key); return key==='tea'?299n:100n }
    let actual
    if (language==='cork') {
      const {withApp,real_js,unwrap}=await load('out/crk_runtime.js')
      actual=await withApp(app.start({Js:real_js},{host:{shop:{lookup}}}),async instance=>
        unwrap(await instance.quote(sku,BigInt(n))))
    } else actual=await app.quote(sku,BigInt(n),lookup)
    assert.deepEqual(calls,n>0?[sku]:[])
    assert.equal(actual,BigInt(expected))
  } else assert.equal(await app[task.entry??(name==='wire'?'normalize':'step')](...args),expected)
}
process.stdout.write('passed')
