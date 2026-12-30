import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {build} from './build.mjs'
import {study} from '../../scripts/benchmarks/studio.mjs'

test('studio workflows match independent references in both modes',async ()=>{
  const {results}=await study({small:true})
  assert.deepEqual(Object.keys(results),['transform','search','orchestration','trace'])
})

test('batch callbacks retain row captures and reuse only closed computations',async t=>{
  const root=mkdtempSync(join(tmpdir(),'studio-test-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const file=join(root,'Scale.crk')
  writeFileSync(file,`module Scale export (scale)
scale : (Int, List(Int)) -> Int
scale(factor, xs) = do
  scaled = map(xs, x -> x * factor)
  sum(map(scaled, x -> x + 1))
end
`)
  for (const batch of [false,true]) {
    const {path}=build(file,{out:join(root,String(batch)),batch,sourceMap:true})
    const js=readFileSync(path,'utf8')
    assert.equal((js.match(/const \$callback/g)||[]).length,batch?1:0)
    assert.equal(js.includes('let $selected'),batch)
    const m=await import(pathToFileURL(path))
    for (const xs of [[1,5],[],[-7,2,3]]) {
      const factors=[0,5,-2,7]
      const expected=factors.map(k=>BigInt(xs.reduce((n,x)=>n+x*k+1,0)))
      assert.deepEqual(factors.map(k=>m.scale(k,xs)),expected)
      if (batch) assert.deepEqual(m.$batch.scale(factors,xs),expected)
    }
  }
})
