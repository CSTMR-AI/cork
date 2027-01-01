import { createServer } from 'node:http'
import { decodeRequest, greet } from './build/Greeting.js'
import { configuration } from './config.mjs'

export function server() {
  return createServer(async (req,res)=>{
    res.setHeader('Content-Type','text/plain; charset=utf-8')
    if (req.url!=='/greet' || req.method!=='POST') return res.writeHead(404).end()
    let input
    try {
      const chunks = []
      let bytes = 0
      for await (const chunk of req) {
        bytes += chunk.length
        if (bytes > 8192) return res.writeHead(413).end()
        chunks.push(chunk)
      }
      input = decodeRequest(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)))
    } catch {
      return res.writeHead(400).end('Expected a JSON request with a text name')
    }
    const result = greet(input)
    if (result.tag==='Ok') return res.end(result.args[0])
    if (result.args[0].tag==='BlankName') return res.writeHead(422).end('Enter a name')
    res.writeHead(500).end()
  })
}

if (import.meta.main) {
  const {port,name} = configuration(process.env)
  server().listen(Number(port),'127.0.0.1',()=>console.log(name+' listening on '+port))
}
