import '../lang/docs-applications.test.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import { existsSync, globSync, readFileSync } from 'node:fs'
import { posix, join } from 'node:path'
import { createHash } from 'node:crypto'
import { parse } from 'parse5'
import MarkdownIt from 'markdown-it'
import { buildSite, out } from './build.mjs'
import { baseline, cases } from '../conformance/cases.mjs'
import { guides, startGuides } from './pages.mjs'
import { relink } from './llm.mjs'
import { slug } from './markup.mjs'
import { server } from './server.mjs'
import { reserved } from '../lang/checker/source.mjs'
import { catalog } from '../lang/project/help.mjs'
import { reference } from '../lang/checker/find.mjs'
import { workerRunner } from '../lang/playground/test-worker.mjs'
import { previewLesson } from '../lang/playground/build.mjs'
import pkg from '../package.json' with {type:'json'}

const read = file=>readFileSync(file,'utf8')
const md = new MarkdownIt()
const fences = file=>md.parse(read(file),{}).filter(t=>t.type==='fence')
const html = file=>read(join(out,file))
const portablePages = new Map()
const state = await buildSite({portablePages})
const optimize = 'https://cdn.mida.so/js/optimize.js?key=1rZ95mgaRyQ6eReyvJKlzx'
const api = 'https://api-us.mida.so'
const artifacts = new Set(globSync('**/*',{cwd:out}).map(s=>s.replaceAll('\\','/')))
const experimentPages = new Set(read('site/mida-pages.txt').trim().split(/\r?\n/))
const pages = new Map()
const fragments = new Map()
function* nodes(el) {
  yield el
  for (const c of el.childNodes || []) yield* nodes(c)
}
const content = element=>[...nodes(element)].map(n=>n.value || '').join('')
const attr = (n,name)=>n.attrs?.find(a=>a.name===name)?.value
const play = parse(html('playground.html'))
const data = JSON.parse(content([...nodes(play)].find(n=>attr(n,'id')==='data')))
const run = workerRunner(data.worker)
const names = new Set([...data.entries,...data.samples,...data.lessons].map(e=>e.name))
for (const path of artifacts) if (path.endsWith('.html')) {
  const errors = []
  const all = [...nodes(parse(html(path),{onParseError:e=>errors.push(e.code)}))]
  pages.set(path,{all,errors})
  const ids = all.map(n=>attr(n,'id')).filter(Boolean)
  fragments.set(path,new Set(ids))
}

test('portable HTML, unique anchors, fragment destinations, navigation and offline assets',()=>{
  assert.equal(experimentPages.size,94)
  for (const path of experimentPages) assert(pages.has(path),path)
  const failures = []
  function validLink(from,href,tag) {
    if (/^https?:\/\//.test(href)) return
    const [relative,fragment] = href.split('#').map(decodeURIComponent)
    const path = relative?posix.join(posix.dirname(from),relative):from
    if (relative.startsWith('/') || !artifacts.has(path)) failures.push(from+' links to missing '+href)
    if (fragment && path==='playground.html' && tag!=='use') {
      if (!names.has(fragment)) failures.push('Unknown lesson '+fragment)
    } else if (fragment && !fragments.get(path)?.has(fragment)) failures.push(from+' links to missing section '+href)
  }
  for (const [path,{all,errors}] of pages) {
    if (errors.length) failures.push([path,...errors].join(' '))
    assert.equal(all.filter(n=>n.tagName==='h1').length,1,path)
    assert.equal(all.filter(n=>n.tagName==='title' && n.parentNode?.tagName==='head').length,1,path)
    assert.equal(all.filter(n=>attr(n,'id')).length,fragments.get(path).size,'Duplicate id in '+path)
    const published = experimentPages.has(path)
    const scripts = all.filter(n=>n.tagName==='script' && attr(n,'src')===optimize)
    const links = all.filter(n=>n.tagName==='link' && attr(n,'rel')==='preconnect' && attr(n,'href')===api)
    assert.equal(scripts.length,Number(published),path)
    assert.equal(links.length,Number(published),path)
    if (published) {
      assert(!portablePages.get(path).includes('mida.so'),path)
      const csp = all.find(n=>attr(n,'http-equiv')==='Content-Security-Policy')
      assert(csp && all.indexOf(csp)<all.findIndex(n=>n.tagName==='script'),path)
      assert.equal(scripts[0].parentNode.tagName,'head',path)
      assert.equal(attr(scripts[0],'async'),'',path)
      assert.equal(attr(links[0],'crossorigin'),'',path)
      assert.equal(html(path).includes('"abhide"'),path==='index.html',path)
    }
    for (const n of all) {
      if (n.tagName==='img') assert.notEqual(attr(n,'alt'),undefined,path)
      for (const key of ['src','href']) {
        const href = attr(n,key)
        if (!href || (n===scripts[0] && key==='src') || (n===links[0] && key==='href')) continue
        if (n.tagName!=='a' && attr(n,'rel')!=='canonical' && /^(https?:)?\/\//.test(href)) failures.push('Remote dependency '+href)
        validLink(path,href,n.tagName)
      }
    }
  }
  for (const [,src] of html('assets/style.css').matchAll(/url\(([^)]+)\)/g)) validLink('assets/style.css',src)
  for (const [,,route] of state.search) validLink('index.html',route)
  assert.deepEqual([...new Set(failures)],[])
})

test('home experiment targets and anti-flicker policy',()=>{
  const {all} = pages.get('index.html')
  const byId = id=>all.find(n=>attr(n,'id')===id)
  assert.equal(byId('hero-headline').tagName,'h1')
  const headline = byId('hero-headline').childNodes.map(n=>n.tagName==='br'?' ':content(n)).join('')
  assert.equal(headline,'Architecture is part of the program.')
  assert.equal(byId('hero-sub').tagName,'p')
  assert.equal(content(byId('hero-sub')),'Cork is a typed language that compiles to JavaScript. It is being built so that module boundaries, data ownership and protected decisions are part of what a program means, checked by the compiler, so AI coding agents and humans cannot quietly turn an application into a kluge.')
  assert.equal(attr(byId('cta-primary'),'href'),'docs/prompts.html')
  assert.equal(attr(byId('cta-docs'),'href'),'docs/roadmap.html')
  const github = byId('cta-github')
  if (process.env.CORK_REPOSITORY_URL) {
    assert.equal(attr(github,'href'),new URL(process.env.CORK_REPOSITORY_URL).href.replace(/\/$/,''))
    assert.equal(github.parentNode.parentNode.parentNode.tagName,'header')
  } else assert.equal(github,undefined)
  assert.equal(content(byId('cta-primary')),'Start with an agent')
  assert.equal(content(byId('cta-docs')),'See the full roadmap')
  const credit = all.find(n=>n.tagName==='p' && content(n).includes('Created by'))
  assert.match(content(credit),/Created by Daniel Groch · Backed by CSTMR/)
  assert.deepEqual([...nodes(credit)].filter(n=>n.tagName==='a').map(n=>[content(n),attr(n,'href')]),[
    ['Daniel Groch','https://github.com/dgroch'],['CSTMR','https://github.com/CSTMR-AI'],
    ['Roadmap and status','docs/roadmap.html']
  ])
  const script = content(all.find(n=>n.tagName==='script'))
  assert.match(script,/var timeout = 1000;/)
  assert.match(script,/innerHTML='body.*body::after.*z-index:2147483647}'/)
})

test('only the published home page gains inline permissions for Mida',()=>{
  const remote = ' https://cdn.mida.so/js/ https://openfpcdn.io/botd/v1'
  const standard = "default-src 'self'; script-src 'self' blob:"
  const restrictions = "; worker-src blob:; img-src 'self' data:; base-uri 'none'; object-src 'none'; form-action 'none'"
  // Both standalone playgrounds already embed their own scripts and styles.
  const playground = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline' blob:"
  const sandbox = "; worker-src blob:; img-src data:; base-uri 'none'; form-action 'none'"
  function check(all,expected,path) {
    const policies = all.filter(n=>attr(n,'http-equiv')==='Content-Security-Policy')
    assert.deepEqual(policies.map(n=>attr(n,'content')),[expected],path)
  }
  for (const [path,{all}] of pages) {
    if (path==='downloads/cork-playground.html') {
      check(all,playground+sandbox,path)
      continue
    }
    const editor = path==='playground.html'
    const home = path==='index.html'
    const portable = parse(portablePages.get(path).toString())
    check([...nodes(portable)],editor?playground+sandbox:standard+restrictions,'portable '+path)
    if (!experimentPages.has(path)) {
      assert.equal(html(path),portablePages.get(path).toString(),path)
      continue
    }
    if (editor) check(all,playground+remote+sandbox+'; connect-src '+api,path)
    else check(all,standard+remote+(home?" 'unsafe-inline'":'')+restrictions+
      "; connect-src 'self' "+api+(home?"; style-src 'self' 'unsafe-inline'":''),path)
  }
})

test('Markdown links and docs coverage work independently of the web renderer',()=>{
  const sources = [...globSync('docs/*.md'),...globSync('*.md'),...guides.map(g=>g.file).filter(Boolean)]
  for (const file of globSync('docs/*.md')) assert(guides.some(g=>g.file===file.replaceAll('\\','/')),file)
  for (const file of new Set(sources)) {
    const links = [...read(file).matchAll(/\]\(([^)]+)\)|\b(?:href|src)="([^"]+)"/g)]
    for (const [,mdlink,tag] of links) {
      const target = (mdlink || tag).split('#')[0]
      if (target && !target.includes('://')) {
        const dest = posix.join(posix.dirname(file.replaceAll('\\','/')),target)
        assert(existsSync(dest),file+' links to missing '+dest)
      }
    }
  }
  for (const file of ['docs/getting-started.md','docs/getting-started-es.md','docs/licence.md','lang/README.md','RELEASING.md']) {
    const archives=read(file).match(/cstmr-ai-cork-\d[\w.-]+\.tgz/g)
    assert.deepEqual([...new Set(archives)],[state.download.filename],file)
  }
  assert(read('RELEASING.md').includes('release/cork-'+pkg.version+'/'+state.download.filename))
  assert(read('CHANGELOG.md').includes('## '+pkg.version))
  assert(html('downloads.html').includes(state.download.filename))
  assert.equal(state.download.version,pkg.version)
})

test('the reference uses the current CLI and every library operation',()=>{
  const {entries} = reference()
  assert.deepEqual(data.entries,entries)
  assert.equal(names.size,entries.length+data.lessons.length+data.samples.length)
  assert.equal(state.modules.slice(1).flatMap(p=>p.entries).length,entries.length)
  for (const {name} of catalog) assert(fragments.get('docs/cli.html').has(name),name)
  for (const row of entries) {
    const page = 'library/'+row.name.split('.')[0]+'.html'
    assert(state.search.some(([name,,path])=>name===row.name && path.startsWith(page+'#')),row.name)
  }
  for (const page of state.modules.slice(1))
    assert.equal(pages.get(page.path).all.filter(n=>attr(n,'class')==='run').length,page.key==='SignIn'?0:page.entries.length)
  assert(!pages.get('library/SignIn.html').all.some(n=>attr(n,'href')?.includes('playground.html#')))
})

test('the README, playground and homepage teach the same diagnostic, contract and repair',async ()=>{
  const source = fences('README.md').filter(t=>t.info==='crk').map(t=>t.content)
  const {source:broken,fixed} = previewLesson()
  assert.equal(broken.split('\ntest')[0],source[0])
  assert.equal(data.samples.find(row=>row.name==='Print preview').source,broken)
  const line = pages.get('index.html').all.find(n=>attr(n,'class')==='language-crk')
  assert.equal(content(line),broken.trimEnd())
  for (const text of [source[0],broken]) {
    const diagnostics = await run(text)
    assert.equal(diagnostics.ok,false)
    assert.equal(diagnostics.line,5)
    assert.equal(diagnostics.error,'preview omits needs Printer')
  }
  assert.equal((await run(fixed)).checks[0].status,'Passed')
  const example = await run(source[1])
  assert.deepEqual(example.checks.map(c=>c.status),['Passed','Sampled'])
  assert.equal(fences('README.md').find(t=>t.info==='js').content,read('lang/examples/library/report.mjs'))
})

test('the README, editable agent prompts and first working answer agree',async ()=>{
  const doc = fences('docs/prompts.md')
  const prompts = doc.filter(t=>t.info.startsWith('prompt '))
  assert.equal(prompts.length,7)
  assert.equal(fences('README.md').find(t=>t.info==='prompt first').content,prompts[0].content)
  const page = pages.get('docs/prompts.html').all
  for (const t of prompts) {
    const field = page.find(n=>attr(n,'id')==='prompt-'+t.info.split(' ')[1])
    assert.equal(field.tagName,'textarea')
    assert.equal(content(field).replaceAll('\n',' '),t.content.trimEnd().replaceAll('\n',' '))
  }
  const value = id=>content(page.find(n=>attr(n,'id')==='prompt-'+id))
  assert.ok(value('first').endsWith('\nnode lang/cork check cards\nnode lang/cork run cards\nnode lang/cork verify cards --all --fresh\nnode lang/cork build cards'))
  assert.ok(value('adopt').includes('\nnpx --no-install cork init trial --template library --agent\n'))
  assert.equal(page.filter(n=>attr(n,'class')==='prompt-copy').length,prompts.length)
  assert.ok(html('index.html').includes('href="docs/prompts.html">Start with an agent'))
  assert.ok(html('llms.txt').includes('[Agent prompts](docs/prompts.md)'))
  const answer = await run(doc.find(t=>t.info==='crk').content)
  assert.ok(answer.ok,answer.error)
  assert.match(String(answer.value),/Dear Ada/)
  assert.deepEqual(answer.checks.map(c=>c.status),['Passed','Passed','Passed'])
})

test('relink edits only parsed destinations, including images and reference definitions',()=>{
  const sample = prefix=>[
    '`[example](a.md)` and ](a.md) and [real]('+prefix+'a.md) and ``[more](a.md)``',
    '\\[escaped](a.md) [label](<'+prefix+'a.md> "title ](a.md)") ![alt]('+prefix+'a(b).png "image")',
    '', '    [indented](a.md)', '', '~~~', '[fenced](a.md)', '~~~', '',
    '[reference][ref] and ![picture][ref]', '', '[ref]: '+prefix+'a.md "title"', '',
    '| Example | Link |', '| --- | --- |', '| `[same](a.md)` | [same]('+prefix+'a.md) |'
  ].join('\r\n')
  assert.equal(relink(sample(''),href=>'docs/'+href),sample('docs/'))
})

test('documentation, starter and library pages advertise Markdown copies with unchanged code',()=>{
  const code = text=>md.parse(text,{}).flatMap(t=>t.children || [t])
    .filter(t=>['fence','code_block','code_inline'].includes(t.type)).map(t=>t.content)
  const starter = {path:'docs/starter-guide.html',file:'lang/project/agent.md'}
  for (const page of [...guides,starter,...state.modules]) {
    const twin = page.path.replace(/html$/,'md')
    assert(artifacts.has(twin),twin)
    if (page.file) {
      const source = code(read(page.file))
      if (page.key==='implementation') source.push(...cases.map(c=>c.id))
      assert.deepEqual(code(html(twin)),source,twin)
    }
    const link = pages.get(page.path).all.find(n=>n.tagName==='link' && attr(n,'rel')==='alternate' && attr(n,'type')==='text/markdown')
    assert.equal(link && attr(link,'href'),posix.basename(twin),page.path)
  }
})

test('Markdown editions and both llms files resolve local files and fragments',()=>{
  const reader = new MarkdownIt({html:true})
  const targets = new Map(fragments), links = [], missing = []
  targets.set('playground.html',names)
  for (const from of artifacts) {
    if (!from.endsWith('.md') && !/^llms.*\.txt$/.test(from)) continue
    const text = html(from), ids = new Set()
    assert.doesNotMatch(text,/mida\.so|googletagmanager\.com|google-analytics\.com/i,from)
    targets.set(from,ids)
    for (const n of nodes(parse(reader.render(text)))) {
      assert.notEqual(n.tagName,'script',from)
      if (attr(n,'id')) ids.add(attr(n,'id'))
      if (/^h[1-6]$/.test(n.tagName)) {
        const base = slug(content(n))
        let id = base, i = 0
        while (ids.has(id)) id = base+'-'+(++i)
        ids.add(id)
      }
      const href = attr(n,'href') ?? attr(n,'src')
      if (href!==undefined) links.push([from,href])
    }
  }
  for (const [from,href] of links) {
    if (/^[a-z]+:/i.test(href)) continue
    const [relative,fragment] = href.split('#').map(decodeURIComponent)
    const target = relative?posix.join(posix.dirname(from),relative):from
    if (relative.startsWith('/') || !artifacts.has(target)) missing.push(from+' links to missing '+href)
    else if (fragment && !targets.get(target)?.has(fragment)) missing.push(from+' links to missing section '+href)
  }
  assert.deepEqual(missing,[])
})

test('the agent index links to Markdown and the local server serves it as text/markdown',async()=>{
  for (const name of ['library/Text.md','docs/agent.md','docs/cli.md']) assert(html('llms.txt').includes('('+name+')'),name)
  const full = html('llms-full.txt')
  for (const text of ['Source: docs/agent.md','Source: docs/spec.md','## cork check','## Text.trim']) assert(full.includes(text),text)
  const app = server(out)
  await new Promise(done=>app.listen(0,'127.0.0.1',done))
  try {
    const reply = await fetch('http://127.0.0.1:'+app.address().port+'/docs/spec.md')
    assert.equal(reply.status,200)
    assert.equal(reply.headers.get('content-type'),'text/markdown; charset=utf-8')
  } finally { app.close() }
})

test('the reference distinguishes the development compiler from the historical architecture pin',()=>{
  assert(read('lang/SPEC.md').includes('Compiler **'+pkg.version+'**'))
  assert(read('lang/DECISIONS.md').includes('**'+pkg.version+'**'))
  const licence = read('docs/licence.md')
  assert(licence.includes('**'+pkg.version+'**'))
  assert(licence.includes('['+baseline.baseline.version+' baseline source ZIP](https://github.com/CSTMR-AI/cork/archive/'+baseline.baseline.commit+'.zip)'))
})

test('the spec and historical review link to current architecture results',()=>{
  for (const [page,id] of [['spec','12-delivery-and-evaluation'],['decisions','1-blockers-and-replies']]) {
    const {all} = pages.get('docs/'+page+'.html')
    assert(fragments.get('docs/'+page+'.html').has(id))
    assert(all.some(n=>attr(n,'href')==='implementation.html'))
    assert.match(html('docs/'+page+'.html'),/Historical/)
  }
  const rows = pages.get('docs/implementation.html').all.filter(n=>n.tagName==='tr').slice(1)
  assert.equal(rows.length,cases.length)
  for (const [i,{id,milestone,description,pending,gap}] of cases.entries()) {
    const cells = rows[i].childNodes.filter(n=>n.tagName==='td').map(content)
    assert.deepEqual(cells,[milestone,id,description,gap?'Known gap · '+gap:pending?'Pending':'Implemented'])
    assert(state.search.some(([name,,path])=>name===id && path==='docs/implementation.html#'+attr(rows[i],'id')))
  }
})

test('reference Run and Edit controls select only complete browser examples',()=>{
  for (const [key,count] of [['samples',8],['agent',6],['standard-library',1],['spec',0]]) {
    const page = guides.find(g=>g.key===key)
    const {all} = pages.get(page.path)
    const snippets = all.filter(n=>attr(n,'class')==='snippet')
    const blocks = fences(page.file)
    assert.equal(snippets.length,blocks.length)
    assert.equal(all.filter(n=>attr(n,'class')==='run').length,count)
    let sample = -1
    for (const [i,{info,content:source}] of blocks.entries()) {
      const items = [...nodes(snippets[i])]
      const edit = items.find(n=>attr(n,'class')==='edit')
      const run = items.some(n=>attr(n,'class')==='run')
      if (info==='crk') sample++
      const runnable = info==='crk' && key!=='spec' && !(key==='samples' && [3,6].includes(sample))
      assert.equal(run,runnable,key+' fence '+i)
      assert.equal(!!edit,runnable)
      if (!edit) continue
      const href = attr(edit,'href')
      const name = decodeURIComponent(href.split('#')[1])
      assert.equal(data.lessons.find(row=>row.name===name)?.source,source)
      assert.equal(content(items.find(n=>n.tagName==='code')),source.trimEnd())
      if (key==='samples') {
        assert.equal(name,'Sample '+sample)
        assert(read(page.file).includes('http://127.0.0.1:4173/playground.html#'+encodeURIComponent(name)))
        assert.equal(all.filter(n=>attr(n,'href')===href).length,2)
      }
    }
  }
})

test('lesson names and Edit links omit heading numbers but keep sample and file numbers',()=>{
  for (const {name} of data.lessons) assert.doesNotMatch(name,/^\d+[.)]\s+/)
  for (const {lesson} of Object.values(startGuides)) assert(names.has(lesson))
  assert(names.has('Sample 0'))
  assert(names.has('Agent guide · Effects and failure boundaries 2'))
  assert(names.has('Price the cards'))
  assert(html('docs/tutorial.html').includes('playground.html#Price%20the%20cards'))
})

test('each runnable guide fence opens the exact source in a fresh compiler and yields evidence',async ()=>{
  const programs = guides.filter(p=>p.guide || ['samples','agent','standard-library'].includes(p.key))
    .flatMap(p=>fences(p.file).filter(t=>t.info==='crk')
      .filter((_,i)=>p.key!=='samples' || ![3,6].includes(i))
      .map(t=>({source:t.content,lang:startGuides[p.key]?.lang ?? 'en'})))
  assert.deepEqual(data.lessons.map(({source,lang})=>({source,lang})),programs)
  assert.deepEqual(data.lessons,state.lessons)
  const checks = []
  for (const {name,source} of data.lessons) {
    const result = await run(source)
    assert(result.ok,name+' '+JSON.stringify(result))
    assert(result.value!==undefined || result.checks?.length,name+' did not produce a result')
    checks.push(...result.checks)
  }
  assert(checks.some(c=>c.status==='Sampled' && c.accepted===20))
  for (const [page,source] of [['services','stock.crk'],['data','wire/Order.crk'],['adoption','library/Tags.crk'],['effects','preview.crk'],['javascript','host/shop.mts']])
    assert(fences('docs/'+page+'.md').some(f=>f.content===read('lang/examples/'+source)),page+' example drifted from '+source)
})

test('standalone downloads are checksummed and the offline compiler is the same build',()=>{
  const files = pages.get('downloads.html').all.filter(n=>n.tagName==='a' && attr(n,'download')!==undefined)
  const expected = html('downloads/SHA256SUMS.txt').trim().split('\n').map(line=>'downloads/'+line.split('  ')[1])
  assert.deepEqual(files.map(n=>attr(n,'href')),expected)
  for (const line of html('downloads/SHA256SUMS.txt').trimEnd().split('\n')) {
    const [digest,filename] = line.split('  ')
    assert.equal(createHash('sha256').update(readFileSync(join(out,'downloads',filename))).digest('hex'),digest)
  }
  const standalone = html('downloads/cork-playground.html')
  assert(!/<script[^>]*\bsrc=|<link[^>]*href="https?:/i.test(standalone))
  assert.equal(JSON.parse(standalone.match(/<script id="data" type="application\/json">([\s\S]*?)<\/script>/)[1]).worker,data.worker)
  assert.equal(JSON.parse(html('assets/compiler.js').slice('globalThis.CORK_WORKER='.length,-1)),data.worker)
})

test('the homepage connects upgrade control to the charter and a local feedback example',()=>{
  const {all} = pages.get('index.html')
  const hero = all.find(n=>attr(n,'class')==='frame hero')
  const cycle = all.find(n=>attr(n,'id')==='evolution')
  const links = section=>[...nodes(section)].map(n=>attr(n,'href'))
  assert.ok(links(hero).includes('docs/stability.html'))
  assert.ok(links(hero).includes('#evolution'))
  assert.match(content(hero),/Developer preview/)
  assert.ok(links(cycle).includes('docs/feedback.html'))
  assert.match(content(cycle),/opt-in and local/)
  assert.match(content(cycle),/decode/)
  assert.match(content(cycle),/regression test/)
})

test('the searchable index matches diagnostic identifiers in the compiler sources',()=>{
  // Include the hint table, fallback codes, default parameters and codes passed
  // to helpers (e.g. reject). Do not rely on the spelling of a code property.
  const other = new Set(['NFC','NFKD','ENOENT','SIGINT','SIGTERM','CI','WORDS','FILE','TOKEN'])
  const codes = new Set()
  for (const file of globSync('lang/{checker,compiler,project,verify}/**/*.{js,mjs,ts}')) {
    if (file.endsWith('.test.mjs')) continue
    for (const [,code] of read(file).matchAll(/['"`]([A-Z][A-Z_0-9]+)['"`]/g))
      if (!other.has(code)) codes.add(code)
  }
  const headings = state.search.filter(([,,path])=>path.startsWith('docs/diagnostics.html#')).map(([title])=>title)
  assert.deepEqual(headings.sort(),[...codes].sort())
})

test('A–Z links cover every inventory, including words that are also operators',()=>{
  const path = 'docs/az.html'
  const items = pages.get(path).all.filter(n=>n.tagName==='li')
  const links = items.map(item=>{
    const a = [...nodes(item)].find(n=>n.tagName==='a')
    return [content(a),attr(a,'href')]
  })
  const expected = [
    ...state.search.filter(([,,url])=>url.startsWith('library/') && url.includes('#'))
      .map(([name,,url])=>[name,'../'+url]),
    ...catalog.map(({name})=>['cork '+name,'cli.html#'+name]),
    ...[...reserved].map(word=>[word,'syntax.html#reserved-words']),
    ...state.search.filter(([,,url])=>url.startsWith('docs/diagnostics.html#'))
      .map(([code,,url])=>[code,url.slice(5)])
  ]
  const table = read('docs/syntax.md').split('### Operator precedence\n')[1].split('\n#')[0]
  const rows = table.split('\n').filter(line=>line.startsWith('| ')).slice(2)
  const operators = new Set(rows.flatMap(row=>Array.from(row.matchAll(/`([^`]+)`/g),m=>m[1].replace('\\|','|'))))
  for (const op of operators) expected.push([op,'syntax.html#operator-precedence'])
  assert.deepEqual(links.sort(),expected.sort())
})

test('each article and source viewer links to its editable source and identifies its build on GitHub',()=>{
  const repo = pkg.repository.url.replace(/^git\+/,'').replace(/\.git$/,'')
  const sources = new Map(guides.map(g=>[g.path,g.file]))
  sources.set('docs/az.html','site/az.mjs')
  sources.set('docs/cli.html','lang/project/help.mjs')
  sources.set('docs/diagnostics.html','site/diagnostics.mjs')
  sources.set('docs/starter-guide.html','lang/project/agent.md')
  sources.set('library/index.html','site/pages.mjs')
  for (const {path,key} of state.modules.slice(1)) sources.set(path,'lang/examples/reference/'+key+'Examples.crk')
  for (const [source,path] of state.files) sources.set(path,path.endsWith('/index.html')?'site/build.mjs':source)
  for (const [path,{all}] of pages) {
    if (!/^(docs|library|source)\//.test(path)) continue
    const source = sources.get(path)
    assert(source && existsSync(source),path)
    const main = all.find(n=>n.tagName==='main')
    const links = [...nodes(main)].filter(n=>n.tagName==='a')
    const href = label=>attr(links.find(n=>content(n)===label),'href')
    assert.equal(href('Edit this page'),repo+'/edit/develop/'+source,path)
    const url = new URL(href('Report a documentation problem'))
    assert.equal(url.origin+url.pathname,repo+'/issues/new')
    const edition = [...nodes(main)].filter(n=>attr(n,'class')==='crumb').map(content).find(s=>s.startsWith('Cork '))
    assert.match(edition,/ · commit (?:unavailable|[0-9a-f]{12,})$/)
    assert(edition?.includes(pkg.version),path)
    for (const key of ['title','body']) {
      assert(url.searchParams.get(key).includes(path),path)
      assert(url.searchParams.get(key).includes(edition),path)
    }
  }
})

test('the npm recipes link offline source views and show the tested Vitest example',()=>{
  const path = 'docs/recipes.html'
  const links = pages.get(path).all.filter(n=>n.tagName==='a').map(n=>attr(n,'href'))
  assert.ok(links.includes('deployment.html#render-the-same-page-with-react'))
  for (const name of globSync('examples/recipes/{*.mjs,*.html,crk.json,src/*.crk}')) {
    const file = name.replaceAll('\\','/')
    assert.ok(links.includes('../source/'+file+'.html'),file)
  }
  const sample = fences('docs/recipes.md').find(t=>t.info==='js')
  assert.ok(read('examples/recipes/recipes.test.mjs').includes(sample.content))
})

test('home and roadmap distinguish this build from proposals and explain website testing',()=>{
  const {all} = pages.get('index.html')
  const cards = all.filter(n=>attr(n,'class')==='status-card')
  const roadmap = content(pages.get('docs/roadmap.html').all.find(n=>n.tagName==='main'))
  const status = Array(6).fill('Available today')
  const preview = all.find(n=>attr(n,'class')==='status-note')
  assert.ok(content(preview).startsWith('Developer preview '+pkg.version))
  const badges = [...nodes(preview)].filter(n=>n.tagName==='span')
  assert.deepEqual(badges.map(n=>[attr(n,'class'),content(n)]),[['status available','Available today']])
  assert.match(content(all.find(n=>attr(n,'class')==='frame status-band')),/M0 through M5 are available/)
  assert.deepEqual(cards.map(card=>content([...nodes(card)].find(n=>n.tagName==='span'))),status)
  for (const [i,feature] of ['conformance','nested modules','owned tables','to-do','currency-typed money','module cards'].entries()) {
    assert.match(content(cards[i]),new RegExp('M'+i+'.*'+feature,'is'))
    assert.match(roadmap,new RegExp('M'+i+'[^\\n]*'+status[i]))
  }
  assert.match(content(all.find(n=>attr(n,'class')==='answers')),/cork feedback.*off by default.*locally.*Mida/s)
})
