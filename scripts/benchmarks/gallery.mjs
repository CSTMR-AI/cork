import {fileURLToPath,pathToFileURL} from 'node:url'
import {resolve} from 'node:path'

export const source=fileURLToPath(new URL('./Gallery.crk',import.meta.url))
const normalise=s=>s.toLowerCase().normalize('NFC')
function highlighted(s,query) {
  const title=normalise(s), needle=normalise(query), offset=title.indexOf(needle)
  if (offset<0) return {position:-1n,marked:title}
  const prefix=title.slice(0,offset)
  return {position:BigInt([...prefix].length),marked:prefix+'['+needle+']'+title.slice(offset+needle.length)}
}
export function cases(small,count=small?96:12000,textCount=small?16:2500,mixed=false) {
  const tiles=Array.from({length:count},(_,i)=>({key:i,rank:i*13%43,visible:i%9!==0,
    title:(i%3?'🌱 Blue ink':'Amber')+' / '+i+' / '+(i%2?'Sky':'clay')}))
  const filtered=q=>tiles.filter(t=>t.visible&&t.title.toLowerCase().includes(q))
  const keys=xs=>xs.map(t=>BigInt(t.key))
  const ranked=xs=>keys(xs.slice().sort((a,b)=>a.rank-b.rank))
  const queries=['blue','amber','absent','sky']
  const repeated=queries.map(q=>ranked(filtered(q)))
  const single=(m,name,...args)=>m.$batch?m.$batch[name]([tiles],...args)[0]:m[name](tiles,...args)
  const texts=Array.from({length:textCount},(_,i)=>
    'İ🌱 こんにちは '.repeat(2+i%20)+(i%3===0?'Cafe\u0301':i%3===1?'CAFÉ':'Tea')+' 🧑‍🎨'.repeat(i%12))
  const query='café'
  const suite={
    filter:{count,run:m=>single(m,'filter_keys','blue'),expected:keys(filtered('blue'))},
    sort:{count,run:m=>single(m,'rank_keys'),expected:ranked(tiles)},
    search:{count,run:m=>single(m,'search','blue'),expected:repeated[0]},
    repeated:{count,run:m=>queries.map(q=>single(m,'search',q)),expected:repeated},
    prepared:{count,run:m=>{
      const search=m.$batch?.search.prepare?.(tiles) ?? (q=>single(m,'search',q))
      return queries.map(q=>search(q))
    },expected:repeated},
    normalise:{texts,count:texts.length,run:m=>m.$batch?m.$batch.normalise(texts):texts.map(s=>m.normalise(s)),
      expected:texts.map(normalise)},
    highlight:{count:texts.length,run:m=>m.$batch?m.$batch.highlight(texts,query):texts.map(s=>m.highlight(s,query)),
      expected:texts.map(s=>highlighted(s,query))}
  }
  if (mixed) {
    const updated=tiles.slice()
    updated[0]={key:-1,title:'Blue replacement',rank:-1,visible:true}
    suite.mixed={count,tiles,updated,run:m=>{
      const prepare=xs=>m.$batch?.search.prepare?.(xs) ??
        (q=>m.$batch?m.$batch.search([xs],q)[0]:m.search(xs,q))
      const first=prepare(tiles)
      const blue=first('blue'), sky=first('sky')
      const next=prepare(updated)
      return [blue,sky,next('blue'),first('absent'),next('amber'),single(m,'filter_keys','sky'),single(m,'rank_keys')]
    },expected:[repeated[0],repeated[3],[-1n,...repeated[0]],[],repeated[1],keys(filtered('sky')),ranked(tiles)]}
  }
  return suite
}
export async function gallery(options) {
  const {study}=await import('./studio.mjs')
  return study({...options,source,cases})
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url)
  console.log(JSON.stringify(await gallery({baseline:process.argv[2],only:process.argv[3]})))
