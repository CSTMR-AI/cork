import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { resolve, join, extname, sep } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

const base = fileURLToPath(new URL('dist',import.meta.url))

const types = {'.js':'text/javascript; charset=utf-8','.html':'text/html; charset=utf-8',
  '.css':'text/css; charset=utf-8','.woff2':'font/woff2','.svg':'image/svg+xml',
  '.zip':'application/zip','.png':'image/png','.vsix':'application/octet-stream','.md':'text/markdown; charset=utf-8','.txt':'text/plain; charset=utf-8','.tgz':'application/gzip'}
export function server(out=base) {
  return createServer(async (req,res)=>{
    try {
      if (!['GET','HEAD'].includes(req.method)) { res.writeHead(405).end(); return }
      let path = decodeURIComponent(new URL(req.url,'http://localhost').pathname)
      if (path.endsWith('/')) path+='index.html'
      const file = join(out,path)
      if (!file.startsWith(out+sep) || !types[extname(file)]) throw new Error()
      const data = await readFile(file)
      res.writeHead(200,{'Content-Type':types[extname(file)],'X-Content-Type-Options':'nosniff',
        'Content-Length':data.length,'Cache-Control':'no-cache'})
      res.end(req.method==='HEAD'?undefined:data)
    } catch { res.writeHead(404,{'Content-Type':'text/plain'}).end('Page not found.') }
  })
}

export function listen(out=base) {
  const app = server(out)
  app.listen(Number(process.env.PORT || 4173),'127.0.0.1',()=>{
    console.log('Cork documentation at http://127.0.0.1:'+app.address().port+'/')
    console.log('Ctrl+C stops the server.')
  })
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) listen()
