// Standalone synthetic receiver. Never imported by the compiler or feedback sync.
import {createServer} from 'node:http'
import {createHash,randomBytes,randomUUID} from 'node:crypto'
import {writeFileSync} from 'node:fs'
import {dirname,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {accept,day,inbox,privateDir,withdraw} from '../../lang/feedback/intake.mjs'
import {uuid} from '../../lang/feedback/schema.mjs'

const digest=value=>createHash('sha256').update(value).digest('hex')
const root='/v1/contributions'
const limit=16384

function grants(s,now) {
  const keys=s.grants??={}
  for (const [hash,g] of Object.entries(keys)) if (g.expires<=now) delete keys[hash]
  return keys
}

export function issue(dir,file) {
  privateDir(dirname(resolve(file)))
  const token=randomBytes(32).toString('hex')
  return inbox(dir,(s,now)=>{
    const keys=grants(s,now)
    const grant={id:randomUUID(),expires:now+7*day}
    writeFileSync(file,token,{flag:'wx',mode:0o600})
    keys[digest(token)]=grant
    return grant
  })
}

export function revoke(dir,id) {
  return inbox(dir,(s,now)=>{
    const keys=grants(s,now)
    const hash=Object.keys(keys).find(k=>keys[k].id===id)
    if (!hash) throw Error('No active grant')
    delete keys[hash]
    return {id,revoked:true}
  })
}

function route(s,now,grant,method,id,raw) {
  if (method==='POST') {
    let packet
    try { packet=JSON.parse(raw) } catch { return [400] }
    if (packet?.synthetic!==true) return [422]
    const existing=s.records[packet.id]
    if (existing && existing.grant!==grant) return [409]
    if (!existing && Object.keys(s.records).length+Object.keys(s.removed).length>=1000) return [429]
    const receipt=accept(s,raw,now)
    if (receipt.state==='rejected') return [receipt.reason==='schema'?422:409]
    s.records[receipt.id].grant=grant
    return [receipt.duplicate?200:201,receipt]
  }
  const record=s.records[id]
  if (!record || record.grant!==grant) return [404]
  if (method==='DELETE') return [200,withdraw(s,id,now)]
  return [200,{id,state:'accepted',receipt:record.receipt,expires:record.expires}]
}

export function listen(dir,port=0,allow=()=>true) {
  const identity=inbox(dir,s=>s.id)
  const server=createServer({maxHeaderSize:4096,requestTimeout:10000,headersTimeout:5000},async(req,res)=>{
    function reply(status,result={status}) {
      res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','Connection':'close'})
      res.end(JSON.stringify(result))
    }
    try {
      const match=/^Bearer ([0-9a-f]{64})$/.exec(req.headers.authorization??'')
      if (!match) return reply(401)
      const hash=digest(match[1])
      const authorized=fn=>inbox(dir,(s,now)=>{
        const grant=grants(s,now)[hash]
        return grant && s.id===identity ? fn(s,now,grant.id) : [401]
      })
      const {method,url}=req
      const id=url.slice(root.length+1)
      if (method==='POST' && url===root) {
        if (authorized(()=>[200])[0]!==200) return reply(401)
        if (req.headers['content-type']!=='application/json' || req.headers['content-encoding']) return reply(415)
        if (Number(req.headers['content-length'])>limit) return reply(413)
        const parts=[]
        let bytes=0
        for await (const chunk of req.iterator({destroyOnReturn:false})) {
          bytes+=chunk.length
          if (bytes>limit) return reply(413)
          parts.push(chunk)
        }
        const raw=Buffer.concat(parts).toString('utf8')
        // Recheck authorisation in the same transaction that stores the row.
        return reply(...authorized((s,now,key)=>allow(s.grants[hash],raw) ? route(s,now,key,method,null,raw) : [422]))
      }
      if (!['GET','DELETE'].includes(method) || !url.startsWith(root+'/') || !new RegExp(uuid.pattern).test(id))
        return reply(404)
      return reply(...authorized((s,now,key)=>route(s,now,key,method,id)))
    } catch { reply(503) }
  })
  server.maxConnections=16
  server.setTimeout(10000,socket=>socket.destroy())
  return server.listen(port,'127.0.0.1')
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  const [action,dir,arg,...rest]=process.argv.slice(2)
  if (action==='serve' && dir && !arg) {
    const server=listen(dir)
    server.once('listening',()=>console.log('http://127.0.0.1:'+server.address().port+root))
  } else if (['issue','revoke'].includes(action) && arg && !rest.length)
    console.log(JSON.stringify(action==='issue'?issue(dir,arg):revoke(dir,arg)))
  else throw Error('Use serve DIR, issue DIR TOKEN_FILE or revoke DIR GRANT_ID')
}
