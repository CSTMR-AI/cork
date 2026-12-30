import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from './build.mjs'
import {gallery} from '../../scripts/benchmarks/gallery.mjs'

async function fixture(t) {
  const out=mkdtempSync(join(tmpdir(),'cork-gallery-'))
  t.after(()=>rmSync(out,{recursive:true,force:true}))
  const file=fileURLToPath(new URL('../../scripts/benchmarks/Gallery.crk',import.meta.url))
  const {path}=build(file,{out,batch:true})
  return {api:await import(pathToFileURL(path)),out}
}

test('gallery batch and ordinary operations match reference results',async ()=>{
  await gallery({small:true})
})

test('prepared inputs belong to one query closure and results never alias them',async t=>{
  const {api:{$batch:b}}=await fixture(t)
  const tile={key:1,title:'Blue',rank:4,visible:true}
  const tiles=[tile,tile]
  const echo=b.echo.prepare(tiles), search=b.search.prepare(tiles)
  tile.key=2
  tiles.pop()
  const changed=b.search.prepare(tiles)
  const rows=echo()
  rows[0].key=3n
  assert.equal(rows[1].key,1n)
  assert.equal(echo()[0].key,1n)
  assert.deepEqual(search('blue'),[1n,1n])
  assert.deepEqual(changed('blue'),[2n])
  assert.throws(()=>search(),/wrong number/)
  assert.throws(()=>search('\ud800'),/argument 2/)
  assert.throws(()=>echo(1),/wrong number/)
  assert.throws(()=>b.search.prepare(tiles,1),/wrong number/)
  assert.throws(()=>b.search.prepare([,tile]),TypeError)
  assert.throws(()=>b.search.prepare([tile,{...tile,rank:0.1}]),/rank/)
  let reads=0
  assert.throws(()=>b.search.prepare([{...tile,get title(){reads++;return ''}}]),TypeError)
  assert.equal(reads,0)
  assert.deepEqual(search('red'),[])
  assert.equal(b.highlight.prepare,undefined)
})

test('stable integer sort retains ties and precision, text keeps scalar order',async t=>{
  const {api:{$batch:b}}=await fixture(t)
  const large=1n<<90n
  const tiles=[large+1n,large,-large,large].map((rank,key)=>({rank,key,visible:true,title:''}))
  assert.deepEqual(b.rank_keys.prepare(tiles)(),[2n,1n,3n,0n])
  assert.deepEqual(b.alphabetic.prepare(['😀','\ue000','a'])(),['a','\ue000','😀'])
})

test('scalar slices and highlights respect supplementary characters and negative limits',async t=>{
  const {api:{$batch:b}}=await fixture(t)
  const texts=['','ASCII','🌱a🪴','\u{10000}\u{10ffff}','i\u0307👩‍🎨']
  for (const i of [-1e6,-3,-1,0,1,3,1e6]) for (const j of [-3,-1,0,1,2,1e6])
    assert.deepEqual(b.span(texts,i,j),texts.map(s=>[...s].slice(i,j).join('')))
  assert.deepEqual(b.highlight(['İ😀Cafe\u0301',''],'😀'),[
    {position:2n,marked:'i\u0307[😀]café'},{position:-1n,marked:''}])
  assert.deepEqual(b.highlight(['🌱'],''),[{position:0n,marked:'[]🌱'}])
})

test('prepared list declarations infer remaining inputs and one result',async t=>{
  const {out}=await fixture(t)
  writeFileSync(join(out,'use.mts'),`import {$batch} from './Gallery.js'
const query=$batch.search.prepare([{key:1,title:'a',rank:0n,visible:true}])
const results:readonly bigint[]=query('a')
// @ts-expect-error a query needs text
query(1)
// @ts-expect-error only List first arguments offer prepare
$batch.highlight.prepare('x')
// @ts-expect-error missing tile fields
$batch.search.prepare([{key:1}])
`)
  if (process.env.CRK_TSC) execFileSync(process.env.CRK_TSC,
    ['--strict','--noEmit','--module','NodeNext','--target','ES2022','use.mts'],{cwd:out,stdio:'inherit'})
  else t.diagnostic('Set CRK_TSC for strict checks')
})
