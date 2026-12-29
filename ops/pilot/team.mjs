import {lstatSync,readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

export function fixture(slot) {
  if (!['1','2','3'].includes(slot)) throw Error('Expected slot 1, 2 or 3')
  return {schema:'cork.contribution/1',id:'00000000-0000-4000-8000-00000000000'+slot,
    project:'00000000-0000-4000-8000-10000000000'+slot,synthetic:true,version:'0.1.0',complexity:'low',
    kind:'finding',data:{topic:'ordering',category:'diagnostic',impact:'low',confidence:'high',quality:'test'}}
}

export async function exercise(url,slot,key,phase) {
  const packet=fixture(slot), body=JSON.stringify(packet)
  async function send(method,expected,payload,auth=true) {
    const headers={'content-type':'application/json'}
    if (auth) headers.authorization='Bearer '+key
    const response=await fetch(url+'/v1/contributions'+(method==='POST'?'':'/'+packet.id),
      {method,headers,body:payload,redirect:'error',signal:AbortSignal.timeout(10000)})
    if (!expected.includes(response.status)) throw Error('Unexpected HTTP '+response.status)
    return response.json()
  }
  await send('GET',[401],undefined,false)
  if (phase==='withdraw') {
    await send('DELETE',[200,404])
    await send('GET',[404])
    return
  }
  if (phase!=='submit') throw Error('Expected submit or withdraw')
  await send('POST',[422],JSON.stringify({...packet,synthetic:false}))
  await send('POST',[422],JSON.stringify({...packet,complexity:'medium'}))
  const first=await send('POST',[200,201],body)
  const retry=await send('POST',[200],body)
  const status=await send('GET',[200])
  if (!first.receipt || first.receipt!==retry.receipt || first.receipt!==status.receipt || !retry.duplicate)
    throw Error('Receipt mismatch')
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  const [url,slot,file,phase]=process.argv.slice(2)
  const stat=lstatSync(file)
  if (!stat.isFile() || stat.uid!==process.getuid() || stat.mode&0o077 ||
      !/^https:\/\/[a-z0-9.-]+:8443$/.test(url) || process.env.NODE_TLS_REJECT_UNAUTHORIZED==='0')
    throw Error('Require private key file and verified pilot HTTPS origin')
  const key=readFileSync(file,'utf8')
  if (!/^[0-9a-f]{64}$/.test(key)) throw Error('Invalid grant')
  await exercise(url,slot,key,phase)
  console.log('Synthetic slot',slot,phase,'passed')
}
