import { mkdirSync, writeFileSync, readFileSync, readdirSync, copyFileSync, statSync, existsSync, lstatSync, mkdtempSync, renameSync, rmSync } from 'node:fs'
import { join, dirname, basename, resolve, posix } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { evaluate, runConformance, formatReport } from '../conformance/run.mjs'
import { writeDownloads } from './downloads.mjs'
import { pack, root } from '../scripts/pack.mjs'
import { buildWorker, inline, page as playgroundPage } from '../lang/playground/build.mjs'
import { reference } from '../lang/checker/find.mjs'
import { withMida } from './mida.mjs'
import { indexPage } from './az.mjs'
import { home } from './home.mjs'
import { guides, libraryPages, playground } from './pages.mjs'
import { layout, codeBox, escape, linkFrom } from './markup.mjs'
import { fromMarkdown, article, libraryPage, cliPage, sourceBody } from './document.mjs'

const file = name=>readFileSync(join(root,name),'utf8')
// Experiment 39190 keeps the published URLs from main (ef8bcaa).
// New guides and source viewers retain the portable policy by default.
const midaPages = new Set(file('site/mida-pages.txt').trim().split(/\r?\n/))
export const out = join(root,'dist')
function publicURL(value) {
  if (!value) return ''
  const url = new URL(value)
  if (url.protocol!=='https:' || url.username || url.password || url.search || url.hash)
    throw new Error('Use a public HTTPS URL without credentials, query or fragment.')
  return url.href.replace(/\/$/,'')
}
const repo = publicURL(process.env.CORK_REPOSITORY_URL)
const origin = publicURL(process.env.CORK_SITE_URL)

async function generate(dest,sourceArchive,portablePages) {
  const asset = path=>{const target=join(dest,path); mkdirSync(dirname(target),{recursive:true}); return target}
  const put = (path,value)=>writeFileSync(asset(path),value)
  const copy = (source,path)=>copyFileSync(join(root,source),asset(path))
  const files = new Map(), search = [], lessons = []
  const {entries} = reference()
  const modules = libraryPages(entries)
  const download = pack(join(dest,'downloads'))
  if (sourceArchive) {
    download.source = 'cork-'+download.version+'-source.zip'
    put('downloads/'+download.source,sourceArchive)
  }
  const extension = process.env.CORK_VSIX
  if (extension) {
    const manifest = JSON.parse(file('lang/editor/vscode/package.json'))
    download.extension = manifest.name+'-'+manifest.version+'.vsix'
    if (basename(extension)!==download.extension) throw new Error('Expected '+download.extension)
    copyFileSync(resolve(extension),asset('downloads/'+download.extension))
  }
  search.push(['Downloads','Project','downloads.html','Install source ZIP offline compiler archive VSIX'])
  const {markdown,routes} = indexPage(entries)
  if (file('docs/az.md')!==markdown) throw new Error('Stale docs/az.md. Run node site/az.mjs')
  const report = evaluate(await runConformance())
  if (!report.ok) throw new Error(formatReport(report))
  const context = {files,search,lessons,download,routes,report}
  const publish = (path,html)=>{
    portablePages?.set(path,Buffer.from(html))
    put(path,midaPages.has(path)?withMida(html,path):html)
  }
  const write = options=>publish(options.path,layout({...options,repo,origin}))
  write({path:'index.html',active:'home',title:'Cork · Architecture, checked by the compiler.',
    description:'Cork is being built so that module boundaries, data ownership and protected decisions are part of what a program means, checked by the compiler — so AI coding agents and humans cannot quietly turn an application into a kluge.',
    body:home(download.version,entries.length),compiler:true})
  for (const page of [...guides,{file:'lang/project/agent.md',path:'docs/starter-guide.html',label:'Starter instructions',group:'Develop'}]) {
    const doc = page.key==='cli'?cliPage(page,search):fromMarkdown(page,context)
    write({...doc,path:page.path,active:page.key==='prompts'?'prompts':'docs',body:article(page,guides,doc),compiler:doc.html.includes('class="run"')})
  }
  for (const page of modules) {
    const doc = libraryPage(page,modules,search)
    write({...doc,path:page.path,active:'library',body:article(page,modules,doc,true),compiler:!!page.entries})
  }
  // Only linked source and known example formats are included. Never serve the
  // checkout, caches, manifests containing credentials or arbitrary directories.
  for (const [source,path] of files) {
    const decision = /^scripts\/stability\/decisions\/[a-z0-9-]+\.json$/.test(source) && lstatSync(source).isFile()
    const example = /^examples\/recipes\/(?:src\/\w+\.crk|[\w.-]+\.mjs|index\.html|crk\.json)$/.test(source) ||
      ['examples/m3-todo/cli.mjs','examples/m3-todo/demo.mjs'].includes(source)
    if ((!decision && !example && !/^(lang|assets)(?:\/|$)/.test(source)) || source.includes('..') || lstatSync(source).isSymbolicLink())
      throw new Error('Unsupported source link '+source)
    const label = basename(source)
    const ext = label.split('.').pop()
    let body
    const directory = statSync(source).isDirectory()
    if (directory) {
      const names = readdirSync(source).filter(n=>/^[\w.-]+\.(?:crk|js|mjs|mts|json|html|svg)$/.test(n)).sort()
      body = '<ul>'+names.map(n=>{
        const file = posix.join(source,n)
        const target = 'source/'+file+'.html'
        files.set(file,target)
        return '<li><a href="'+linkFrom(path,target)+'">'+escape(n)+'</a></li>'
      }).join('')+'</ul>'
    } else body = codeBox(file(source),{title:source,lang:ext})
    write({path,title:label,active:'docs',description:'Source for '+source,body:sourceBody({path,label,file:directory?'site/build.mjs':source},body)})
  }
  for (const name of ['mark.svg','cork.svg','social-preview.png']) copy('assets/'+name,'assets/'+name)
  for (const font of ['bricolage-grotesque','dm-sans','jetbrains-mono']) {
    const from = 'node_modules/@fontsource-variable/'+font
    copy(from+'/files/'+font+'-latin-wght-normal.woff2','assets/'+font+'.woff2')
    copy(from+'/LICENSE','assets/'+font+'-LICENSE.txt')
  }
  for (const name of ['style.css','theme.js']) copy('site/'+name,'assets/'+name)
  const [client,worker,editor,offline] = await Promise.all([
    build({entryPoints:['site/client.mjs'],bundle:true,minify:true,write:false,
      target:'es2023',platform:'browser',format:'iife',charset:'utf8'}),
    buildWorker(), playgroundPage({site:true,lessons}),playgroundPage()
  ])
  put('assets/client.js',client.outputFiles[0].contents)
  put('assets/compiler.js','globalThis.CORK_WORKER='+inline(worker)+';')
  put('assets/search.js','globalThis.CORK_INDEX='+inline({rows:search,library:entries.map(({name,summary,signature})=>({name,summary,signature}))})+';')
  publish(playground,editor)
  put('downloads/cork-playground.html',offline)
  publish('downloads.html',writeDownloads(dest,download,{repo,origin}))
  put('llms.txt',['# Cork','',
    '> Cork is a typed language that compiles to JavaScript. It is being built so that module boundaries, data ownership and protected decisions are part of what a program means, checked by the compiler. Use Node.js 24 and the cork command. Keep .crk and crk.json.','',
    'Use the installed @cstmr-ai/cork archive or node lang/cork from a source checkout. The unscoped npm package cork is unrelated.','',
    'Run cork learn prompts to list agent tasks or cork learn prompt first for a complete example.','',
    '## Guides','',...guides.filter(p=>p.guide).map(p=>'- ['+p.label+']('+p.path+')'),
    '','## Reference','', '- [Agent guide](docs/agent.html)','- [Command index](docs/cli.html)',
    '- [Language specification](docs/spec.html)','- [Standard library](library/index.html)','- [Interop](docs/interop.html)',''
  ].join('\n'))
  return {lessons,files,download,modules,search}
}

export function addBundles(download,target) {
  const label = 'cork-'+download.version
  for (const name of [label+'.zip',label+'-docs.zip'])
    copyFileSync(join(target,name),join(out,'downloads',name))
  const page = writeDownloads(out,download,{repo,origin,bundles:true})
  writeFileSync(join(out,'downloads.html'),withMida(page,'downloads.html'))
}

export async function buildSite({sourceArchive,portablePages}={}) {
  if (resolve(process.cwd())!==resolve(root)) throw new Error('Run the documentation build from the repository root.')
  // Pack before creating any generated artifacts. Only replace a directory
  // created by this builder, after all pages and bundles have succeeded.
  if (existsSync(out) && (lstatSync(out).isSymbolicLink() || !existsSync(join(out,'.cork-docs'))))
    throw new Error('dist is not a Cork docs build. Move it aside before building.')
  const temp = mkdtempSync(join(root,'.cork-docs-'))
  try {
    const state = await generate(temp,sourceArchive,portablePages)
    writeFileSync(join(temp,'.cork-docs'),'Cork documentation build\n')
    if (existsSync(out)) rmSync(out,{recursive:true,force:true})
    renameSync(temp,out)
    return state
  } catch (error) {
    rmSync(temp,{recursive:true,force:true})
    throw error
  }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  const {lessons,download} = await buildSite()
  console.log('Built dist/index.html with '+lessons.length+' guide examples and '+download.filename)
}
