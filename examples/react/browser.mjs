// Run after `cork build examples/react`: node examples/react/browser.mjs
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const items = new Map([['TEA-1',{name:'Green tea',quantity:42}],['CUP-2',{name:'Cup',quantity:7}]])

export async function stockServer() {
  const {outputFiles} = await build({absWorkingDir:fileURLToPath(new URL('.',import.meta.url)),
    entryPoints:['main.mjs'],bundle:true,format:'iife',platform:'browser',write:false})
  const html = await readFile(new URL('index.html',import.meta.url))
  const send = (res,status,type,body)=>res.writeHead(status,{'Content-Type':type}).end(body)
  return createServer((req,res)=>{
    if (req.url==='/') return send(res,200,'text/html; charset=utf-8',html)
    if (req.url==='/page.js') return send(res,200,'text/javascript; charset=utf-8',outputFiles[0].contents)
    const item = req.url.startsWith('/stock/') && items.get(req.url.slice('/stock/'.length))
    return item?send(res,200,'application/json',JSON.stringify(item)):send(res,404,'text/plain','Not found')
  })
}

if (import.meta.main) (await stockServer()).listen(4175,'127.0.0.1',()=>{
  console.log('Open http://127.0.0.1:4175/')
})
