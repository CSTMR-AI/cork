import {adapt as manual} from './manual.mjs'
import {adapt as generated} from './generated.mjs'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from '../../lang/compiler/build.mjs'
import assert from 'node:assert/strict'

const root=mkdtempSync(join(tmpdir(),'cork-adapters-'))
try {
  const file=fileURLToPath(new URL('./Dispatch.crk',import.meta.url))
  const measurements={}
  let expected
  for (const [name,adapt] of Object.entries({manual,generated})) {
    const out=join(root,name)
    const {path}=build(file,{out,batch:name==='generated'})
    const api=await import(pathToFileURL(path))
    const rows=Array.from({length:1000},(_,i)=>({price:i,title:'Note '+i,available:i%2===0}))
    const actions=rows.flatMap(row=>[{tag:'Add',args:[row]},{tag:'Remove',args:[row.title]},{tag:'Reset',args:[]}])
    const events=[]
    const cases={Add:item=>events.push(item.price),Remove:title=>events.push(title),Reset:()=>events.push(null)}
    const actual={...adapt(api,rows,actions,cases),events}
    assert.deepEqual(actual.items,rows.map(row=>({...row,price:BigInt(row.price)})))
    assert.deepEqual(events,rows.flatMap(row=>[BigInt(row.price),row.title,null]))
    if (expected) assert.deepEqual(actual,expected)
    expected=actual
    const code=readFileSync(new URL('./'+name+'.mjs',import.meta.url),'utf8')
    const lines=code.split('\n').filter(s=>s.trim() && !s.trim().startsWith('//'))
    measurements[name]={lines:lines.length,bytes:Buffer.byteLength(lines.join('\n'))}
  }
  console.log(JSON.stringify({synthetic:true,parity:true,rows:1000,actions:3000,measurements}))
} finally { rmSync(root,{recursive:true,force:true}) }
