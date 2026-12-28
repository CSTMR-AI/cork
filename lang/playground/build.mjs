import { build } from 'esbuild'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { join, resolve } from 'node:path'
import { runtimeFiles } from '../compiler/build.mjs'
import { reference } from '../checker/find.mjs'
import { compilerRevision } from '../verify/identity.mjs'

const dir = fileURLToPath(new URL('.',import.meta.url))
const read = name=>readFileSync(join(dir,name),'utf8')
const isMain = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url

async function bundle(entry,options={}) {
  const result = await build({absWorkingDir:dir,entryPoints:[entry],bundle:true,write:false,minify:true,
    platform:'browser',format:'iife',target:'es2023',charset:'utf8',legalComments:'none',...options})
  return result.outputFiles[0].text
}

export async function buildWorker() {
  const files = {'/crk/checker/prelude.crk':read('../checker/prelude.crk')}
  for (const name of readdirSync(join(dir,'../stdlib')).sort())
    if (name.endsWith('.crk')) files['/crk/stdlib/'+name] = read('../stdlib/'+name)
  const host = join(dir,'files.mjs')
  return bundle('worker.mjs',{
    define:{'import.meta.url':JSON.stringify('file:///crk/checker/index.mjs')},
    inject:[host],
    alias:Object.fromEntries(['fs','path','url','util'].map(name=>['node:'+name,host])),
    plugins:[{name:'crk-runtime',setup(builder) {
      builder.onResolve({filter:/^crk-library$/},()=>({path:'library',namespace:'sources'}))
      builder.onLoad({filter:/.*/,namespace:'sources'},()=>({contents:JSON.stringify(files),loader:'json'}))
      builder.onResolve({filter:/^crk-runtime$/},()=>({path:'runtime',namespace:'crk'}))
      builder.onLoad({filter:/.*/,namespace:'crk'},()=>({contents:runtimeFiles().get('crk_runtime.js')}))
    }}]
  })
}

export function inline(value) {
  return JSON.stringify(value).replaceAll('<','\\u003c')
}

export function previewLesson() {
  const fixed = read('../examples/preview.crk')
  const source = fixed.replace('  "Dear "', '  Printer.print(name)\n  "Dear "')
  return {fixed,source}
}

export async function page({site = false, lessons = []} = {}) {
  const worker = await buildWorker()
  const client = await bundle('client.mjs')
  if (/<\/script/i.test(client)) throw new Error('invalid inline script')
  const {revision,entries} = reference()
  const greeting = {name:'Greeting card',summary:'Change Ada to your name and run the program. The test checks that spaces between names survive.',source:read('../examples/greeting.crk')}
  const first = {name:'First program',summary:'Run a function and see its return value.',source:read('../examples/first.crk')}
  const stock = {name:'Stock rollback',summary:'Simulate a service failure and check that inventory rolls back.',source:read('../examples/stock.crk')}
  const preview = {name:'Print preview',summary:'Choose Check, remove the Printer.print(name) line, then Run. Keep the preview free of printer access.',source:previewLesson().source}
  const payload = inline({worker,entries,revision,compiler:compilerRevision(),samples:[greeting,first,stock,preview],lessons})
  const logo = read('../../assets/mark.svg').replace('<svg ','<svg aria-hidden="true" class="logo" ')
  const brand = logo+'<strong>cork</strong>'
  const home = site ? '<a class="home" href="index.html" aria-label="Cork home">'+brand+'</a>' : brand
  return read('index.html').replace('/* STYLE */',()=>read('style.css'))
    .replace('<!-- BRAND -->',()=>home).replace('/* DATA */',()=>payload).replace('/* CLIENT */',()=>client)
}

if (isMain) {
  const out = join(dir,'build')
  const file = join(out,'cork-playground.html')
  const html = await page()
  mkdirSync(out,{recursive:true})
  writeFileSync(file,html)
  console.log(file)
}
