import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

export async function counterServer() {
  // Bundle React but leave the generated ES modules for the browser to import.
  const {outputFiles} = await build({
    absWorkingDir:fileURLToPath(new URL('.',import.meta.url)),
    entryPoints:['page.mjs'],bundle:true,format:'esm',write:false,external:['./build/*']
  })
  const files = new Map([['/page.js',outputFiles[0].contents]])
  for (const path of ['/index.html','/build/Counter.js','/build/crk_runtime.js'])
    files.set(path,await readFile(new URL('.'+path,import.meta.url)))
  return createServer((req,res)=>{
    const path = req.url==='/' ? '/index.html' : req.url
    if (!files.has(path)) return res.writeHead(404).end()
    res.setHeader('Content-Type',path.endsWith('.js')?'text/javascript':'text/html')
    res.end(files.get(path))
  })
}

if (import.meta.main) (await counterServer()).listen(4174,'127.0.0.1',()=>{
  console.log('Open http://127.0.0.1:4174/')
})
