import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from './build.mjs'
import {adapt as manual} from '../../scripts/benchmarks/manual.mjs'
import {adapt as generated} from '../../scripts/benchmarks/generated.mjs'

const file=fileURLToPath(new URL('../../scripts/benchmarks/Dispatch.crk',import.meta.url))
const row={price:3,available:true,title:'fern'}
async function fixture(t,batch=true) {
  const out=mkdtempSync(join(tmpdir(),'bulk-host-'))
  t.after(()=>rmSync(out,{recursive:true,force:true}))
  const {path}=build(file,{out,batch})
  return {out,api:await import(pathToFileURL(path))}
}

test('flat batch conversion keeps scalar data contracts and isolates copies',async t=>{
  const {api:{Item,Bundle,Marker,Invalid,$batch,echo}}=await fixture(t)
  const rows=[row,Object.assign(Object.create(null),row),{...row,price:9007199254740995n}]
  assert.deepEqual($batch.echo(rows),rows.map(x=>echo(x)))
  assert.deepEqual(Item.fromMany(rows),rows.map(Item.from))
  assert.deepEqual(Marker.fromMany([{units:42,tag:'a'}]),[{units:42n,tag:'a'}])
  assert.deepEqual(Invalid.fromMany([Invalid.create(42)]),[Invalid.create(42n)])
  const bundles=Bundle.fromMany([{items:rows},{items:rows}])
  bundles[0].items[0].title='mutated'
  assert.equal(bundles[1].items[0].title,'fern')
  assert.equal(row.title,'fern')
  assert.throws(()=>Item.fromMany([row,{...row,price:1.2}]),/Item\[1\].price/)
  for (const bad of [{...row,price:2**53},{...row,title:'\ud800'},{...row,available:0},
    {...row,[Symbol()]:1},Object.create(row),{...row,other:1},null]) {
    assert.throws(()=>Item.from(bad),TypeError)
    assert.throws(()=>Item.fromMany([bad]),TypeError)
    assert.throws(()=>$batch.echo([bad]),TypeError)
  }
  assert.throws(()=>Item.fromMany([,row]),TypeError)
  assert.throws(()=>Item.fromMany(Object.assign([row],{other:1})),TypeError)
})

test('handwritten and generated adapters snapshot inputs and exhaustive cases before effects',async t=>{
  for (const [adapt,batch] of [[manual,false],[generated,true]]) {
    const {api}=await fixture(t,batch)
    assert.equal(typeof api.Action.matchMany,batch?'function':'undefined')
    const events=[]
    const actions=[{tag:'Add',args:[row]},{tag:'Remove',args:['leaf']},{tag:'Reset',args:[]}]
    const cases={
      Add:item=>{actions[1].args[0]='changed';cases.Reset=null;return events.push(item.price)},
      Remove:name=>events.push(name),Reset:()=>events.push('reset')
    }
    const getter=()=>{events.push('getter')}
    for (const table of [{...cases,Reset:undefined},Object.defineProperty({...cases},'Reset',{get:getter})])
      assert.throws(()=>adapt(api,[row],actions.slice(0,1),table),TypeError)
    assert.throws(()=>adapt(api,[row],[...actions,{tag:'Remove',args:[false]}],cases),TypeError)
    assert.throws(()=>adapt(api,[Object.defineProperty({...row},'price',{get:getter})],actions,cases),TypeError)
    assert.throws(()=>adapt(api,[row],Object.defineProperty([...actions],2,{get:getter}),cases),TypeError)
    assert.deepEqual(events,[])
    const result=adapt(api,[row],actions,cases)
    assert.deepEqual(events,[3n,'leaf','reset'])
    assert.deepEqual(result,{items:[{...row,price:3n}],results:[1,2,3]})
  }
})

test('generated collection helpers enforce payloads and handler completeness in TypeScript',async t=>{
  const {out}=await fixture(t)
  writeFileSync(join(out,'use.mts'),`import {Item, Action} from './Dispatch.js'
const rows=Item.fromMany([{price:2,available:true,title:"tea"}])
const values: readonly (bigint|string|null)[]=Action.matchMany([Action.Add(rows[0])],{
  Add:item=>item.price,Remove:title=>title,Reset:()=>null
})
// @ts-expect-error missing Reset
Action.matchMany([], {Add:item=>item.price,Remove:title=>title})
// @ts-expect-error title must be text
Item.fromMany([{price:2,available:true,title:false}])
// @ts-expect-error records have no variants
Item.matchMany([], {})
`)
  if (process.env.CRK_TSC) execFileSync(process.env.CRK_TSC,
    ['--strict','--noEmit','--module','NodeNext','--target','ES2022','use.mts'],{cwd:out,stdio:'inherit'})
  else t.diagnostic('Set CRK_TSC for strict checks')
})

test('single-pass host records preserve descriptors, proxy reads and first failures',async t=>{
  const {api:{Item,Marker}}=await fixture(t)
  const traps=[]
  const observed=new Proxy(row,{
    get(){assert.fail('unexpected property read')},
    ownKeys(target){traps.push('keys');return Reflect.ownKeys(target)},
    getOwnPropertyDescriptor(target,key){traps.push(key);return Object.getOwnPropertyDescriptor(target,key)}
  })
  const [a,b]=Item.fromMany([observed,observed])
  assert.deepEqual(traps,['keys','price','available','title','keys','price','available','title'])
  assert.deepEqual(a,Item.from(row))
  assert.equal(Object.getPrototypeOf(a),Object.prototype)
  assert.deepEqual(Object.getOwnPropertyDescriptors(a),Object.getOwnPropertyDescriptors(Item.from(row)))
  a.title='other'
  assert.equal(b.title,row.title)
  const marker={tag:'x',units:3}
  assert.deepEqual(Object.getOwnPropertyDescriptors(Marker.fromMany([marker])[0]),
    Object.getOwnPropertyDescriptors(Marker.from(marker)))
  const late={...row,get title(){assert.fail('accessor executed')}}
  assert.throws(()=>Item.fromMany([late]),/own data property title/)
  assert.throws(()=>Item.fromMany([{...row,price:NaN,title:'bad',available:1}]),/Item\[0\].price/)
  assert.throws(()=>Item.fromMany([Object.defineProperty({...row},'hidden',{value:1})]),/shape/)
})

test('bulk host reads preserve descriptor semantics even after earlier proxy effects',async t=>{
  const {api:{Item}}=await fixture(t)
  const hidden=Object.defineProperty({...row},'title',{value:'leaf',enumerable:false})
  const inputs=[Object.freeze({...row}),Object.assign(Object.create(null),row),hidden]
  assert.deepEqual(Item.fromMany(inputs),inputs.map(Item.from))
  for(const key of ['price','title','available']) {
    for(const descriptor of [{get(){assert.fail('read getter')}},{set(){assert.fail('called setter')}}]) {
      const bad=Object.defineProperty({...row},key,descriptor)
      assert.throws(()=>Item.fromMany([row,bad]),new RegExp('own data property '+key))
    }
  }
  const slots=[row,row]
  slots[0]=new Proxy(row,{
    ownKeys(target){
      Object.defineProperty(slots,1,{get(){assert.fail('read replaced slot')}})
      return Reflect.ownKeys(target)
    }
  })
  assert.throws(()=>Item.fromMany(slots),/own data property 1/)
  const observed=[]
  const list=new Proxy([row,row],{
    get(){assert.fail('list get trap')},
    getOwnPropertyDescriptor(target,key){observed.push(key);return Reflect.getOwnPropertyDescriptor(target,key)}
  })
  assert.deepEqual(Item.fromMany(list),[Item.from(row),Item.from(row)])
  assert.deepEqual(observed,['length','length','0','1'])
})
