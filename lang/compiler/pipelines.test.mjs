import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from './build.mjs'
import {cli} from './cli.mjs'

function temp(t) {
  const root=mkdtempSync(join(tmpdir(),'cork-pipelines-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  return root
}

test('return triples explain the pair limit and both suggested shapes check',async t=>{
  const file=join(temp(t),'Three.crk')
  async function check(source,status) {
    writeFileSync(file,'module Three export ('+(source.startsWith('type Triple')?'Triple(..), ':'')+'three)\n'+source+'\n')
    const lines=[]
    const log=s=>lines.push(s)
    assert.equal(await cli(['check',file,'--suggest','--json'],{log,error:log}),status,lines.join('\n'))
    return JSON.parse(lines.join('\n')).diagnostics?.[0]
  }
  const args='(Int, Int, Int) -> '
  const bad=await check('three : '+args+'(Int, Int, Int)\nthree(a,b,c) = (a,b,c)',1)
  assert.equal(bad.code,'SIGNATURE_SYNTAX')
  assert.equal(bad.line,2)
  assert.match(bad.message,/return pair holds exactly two values, found 3/)
  assert.match(bad.suggestion,/type Triple/)
  assert.match(bad.suggestion,/\(a, \(b, c\)\)/)
  assert.doesNotMatch(bad.suggestion,/parameter/)
  const body=await check('three : '+args+'(Int, Int)\nthree(a,b,c) = (a,b,c)',1)
  assert.equal(body.code,'SOURCE_ERROR')
  assert.match(body.suggestion,/type Triple/)
  assert.doesNotMatch(body.suggestion,/parameter/)
  assert.match(body.message,/pair holds exactly two values/)
  await check('three : '+args+'(Int, (Int, Int))\nthree(a,b,c) = (a, (b, c))',0)
  await check('type Triple = { first: Int, second: Int, third: Int }\nthree : '+args+
    'Triple\nthree(a,b,c) = { first: a, second: b, third: c }',0)
})

test('batch pipelines keep tiny frame limits, short circuits and snapshot checks',async t=>{
  const root=temp(t)
  const file=fileURLToPath(new URL('../../scripts/benchmarks/Gallery.crk',import.meta.url))
  const tile={key:1,title:'İ🌱blue',rank:4,visible:true}
  function attempt(fn) {
    try { return fn() } catch(e) { assert.equal(e.name,'FrameLimit'); return e.message }
  }
  for(const maxFrames of [1,2,3,4,5,64]) {
    const {path}=build(file,{out:join(root,String(maxFrames)),batch:true,sourceMap:true,maxFrames})
    const m=await import(pathToFileURL(path))
    for(const xs of [[],[tile],[{...tile,visible:false}]]) {
      assert.deepEqual(attempt(()=>m.$batch.search.prepare(xs)('blue')),attempt(()=>m.search(xs,'blue')))
    }
    const fast=readFileSync(path,'utf8').includes('R.batchRank(')
    if(maxFrames===64) assert.ok(fast)
    if(maxFrames===1) assert.ok(!fast)
    assert.throws(()=>m.$batch.search.prepare([tile,{...tile,rank:0.5}]),/argument 1\[0\]\[1\].rank/)
    assert.throws(()=>m.$batch.search.prepare([{...tile,[Symbol()]:1}]),TypeError)
  }
})

test('batch lowering preserves shadowed functions and unsupported callbacks',async t=>{
  const root=temp(t)
  const file=join(root,'Local.crk')
  writeFileSync(file,`module Local export (titles, changed, project)
text_lower : Text -> Text
text_lower(s) = s <> "!"
titles : List(Text) -> List(Text)
titles(xs) = map(xs, s -> text_lower(s))
changed : (List(Text), Text) -> List(Text)
changed(xs, q) = filter(xs, s -> is_some(text_index(text_lower(s), q)))
project : (List(Int), Int) -> List(Int)
project(xs, factor) = map(xs, n -> n * factor)
`)
  const {path}=build(file,{out:join(root,'out'),batch:true})
  const m=await import(pathToFileURL(path))
  const titles=['Blue','🌱']
  assert.deepEqual(m.$batch.titles.prepare(titles)(),['Blue!','🌱!'])
  assert.deepEqual(m.$batch.changed.prepare(titles)('!'),titles)
  const xs=[3n,-8n,1n<<80n]
  const scale=m.$batch.project.prepare(xs)
  for(const k of [-3n,0n,9n]) assert.deepEqual(scale(k),xs.map(x=>x*k))
})

test('literal lowercase membership preserves whole-string Unicode and literal semantics',async t=>{
  const root=temp(t), file=join(root,'Letters.crk')
  const needles=['blue','i','k','s','ink','ki','ii','kk','Blue','b.ue','', 'ος', 'a'.repeat(33)]
  writeFileSync(file,'module Letters export ('+needles.map((_,i)=>'pick'+i).join(', ')+')\n'+
    needles.map((q,i)=>`pick${i} : List(Text) -> List(Text)
pick${i}(xs) = filter(xs, s -> is_some(text_index(text_lower(s), "${q}")))
`).join(''))
  const pad='x'.repeat(8192)
  const rows=['', 'BLUE', pad+'BlUe', 'bLUE'+pad, pad+'b.UE',pad+'bXue',
    pad+'İ',pad+'K',pad+'ſ',pad+'İnk',pad+'InK',pad+'Kİ',pad+'İi',pad+'KK',pad+'Iİ',pad+' ΟΣ',pad+'𐐀Blue',pad+'A'.repeat(34),pad+'blu',pad+'i']
  for(const batch of [false,true]) {
    const {path}=build(file,{out:join(root,String(batch)),batch})
    const m=await import(pathToFileURL(path))
    assert.equal(readFileSync(path,'utf8').includes('R.batchLowerContains('),batch)
    for(const [i,q] of needles.entries()) {
      const expected=rows.filter(s=>s.toLowerCase().includes(q))
      assert.deepEqual(m['pick'+i](rows),expected)
      if(batch) assert.deepEqual(m.$batch['pick'+i].prepare(rows)(),expected)
    }
  }
})

test('Unicode 17 non-ASCII mappings into literal ASCII words are exhaustive',()=>{
  const mappings=[]
  for(let i=128;i<=0x10ffff;i++) {
    const ch=String.fromCodePoint(i)
    const lower=ch.toLowerCase()
    if(/[a-z]/.test(lower)) mappings.push([ch,lower])
  }
  if(process.versions.unicode==='17.0') assert.deepEqual(mappings,[['İ','i\u0307'],['K','k']])
})

test('batch filter projection fuses only total fields and respects frame limits',async t=>{
  const root=temp(t)
  const file=fileURLToPath(new URL('../../scripts/benchmarks/Gallery.crk',import.meta.url))
  const rows=Array.from({length:400},(_,key)=>({key,rank:0,title:'BLUE',visible:key%3===0}))
  for(const maxFrames of [1,64]) {
    const {path}=build(file,{out:join(root,String(maxFrames)),batch:true,maxFrames})
    const m=await import(pathToFileURL(path))
    assert.equal(readFileSync(path,'utf8').includes('R.batchFilterField('),maxFrames===64)
    const run=fn=>{try{return fn()} catch(e){assert.equal(e.name,'FrameLimit');return e.message}}
    for(const input of [[],rows]) for(const q of ['blue','absent']) {
      const prepared=m.$batch.filter_keys.prepare(input)
      assert.deepEqual(run(()=>prepared(q)),run(()=>m.filter_keys(input,q)))
    }
  }
})

test('only private sorted intermediates can be consumed by a map',async t=>{
  const root=temp(t), file=join(root,'Ordered.crk')
  writeFileSync(file,`module Ordered export (bump, ordered)
bump : List(Int) -> List(Int)
bump(xs) = map(xs, x -> x + 1)
ordered : List(Int) -> List(Int)
ordered(xs) = map(sort_by(xs, x -> x), x -> x + 1)
`)
  const {path}=build(file,{out:join(root,'out'),batch:true})
  const m=await import(pathToFileURL(path))
  assert.match(readFileSync(path,'utf8'),/R\.batchMap\(R\.batchRank\(.*?,true\)/)
  const input=[9n,2n,-3n,2n,10n**31n]
  for(const name of ['bump','ordered']) {
    const expected=m[name](input)
    const snapshot=m.$batch[name].prepare(input)
    const result=snapshot()
    assert.deepEqual(result,expected)
    result[0]=0n
    assert.deepEqual(snapshot(),expected)
    const other=m.$batch[name==='bump'?'ordered':'bump'].reuse(snapshot)
    assert.deepEqual(other(),m[name==='bump'?'ordered':'bump'](input))
    assert.deepEqual(snapshot(),expected)
  }
  assert.deepEqual(input,[9n,2n,-3n,2n,10n**31n])
})

test('reserved block names explain renaming while stray end keeps the block hint',async t=>{
  const file=join(temp(t),'Names.crk')
  async function check(source,status=1) {
    writeFileSync(file,'module Names export ('+(source.startsWith('type Row')?'Row(..), ':'')+'read)\n'+source+'\n')
    const lines=[]
    const log=s=>lines.push(s)
    assert.equal(await cli(['check',file,'--suggest','--json'],{log,error:log}),status,lines.join('\n'))
    return JSON.parse(lines.join('\n')).diagnostics?.[0]
  }
  for(const name of ['end','cleanup']) {
    for(const text of ['read('+name+') = 1','read(\n'+name+'\n) = 1','read(\n'+name+' # parameter\n) = 1','read(x) = do\n  '+name+' = x\n  x\nend','read(x) = do\n  '+name+' : Int = x\n  x\nend']) {
      const bad=await check('read : Int -> Int\n'+text)
      assert.equal(bad.code,name==='cleanup' && !text.includes('do')?'SOURCE_ERROR':'UNEXPECTED_END')
      assert.equal(bad.line,text.includes('\n')?4:3)
      assert.match(bad.message,new RegExp('reserved name '+name))
      assert.ok(bad.suggestion.includes(name+'_value'))
    }
    await check('read : Int -> Int\nread('+name+'_value) = '+name+'_value',0)
    await check('type Row = { '+name+': Int }\nread : Row -> Int\nread(x) = x.'+name,0)
  }
  const stray=await check('read : Int -> Int\nread(x) = x\nend')
  assert.equal(stray.code,'UNEXPECTED_END')
  assert.match(stray.suggestion,/do block/)
})

test('verification metadata cannot collide with public function exports',async t=>{
  const dir=temp(t)
  for(const name of ['runtime','definitions','checks']) {
    const file=join(dir,'Probe.crk')
    const source=`module Probe export (${name})
${name} : Int -> Int
${name}(x) = x + 2
test "seven" do
  expect ${name}(5) == 7
end
`
    writeFileSync(file,source)
    const {path}=build(file,{out:join(dir,name)})
    const api=await import(pathToFileURL(path))
    assert.equal(api[name](5n),7n)
    assert.equal('$verification' in api,false)
    for(const expected of [7,8]) {
      writeFileSync(file,source.replace('== 7','== '+expected))
      for(const flags of [[],['--summary']]) {
        const lines=[]
        const log=s=>lines.push(s)
        const status=await cli(['verify',file,'--fresh',...flags],{log,error:log})
        assert.equal(status,expected===7?0:1,lines.join('\n'))
        if(expected===8) assert.match(lines.join('\n'),/seven/)
      }
    }
  }
})
