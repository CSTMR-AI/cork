import assert from 'node:assert/strict'
import test from 'node:test'
import { existsSync, globSync, readFileSync } from 'node:fs'
import { posix, join } from 'node:path'
import { createHash } from 'node:crypto'
import { parse } from 'parse5'
import MarkdownIt from 'markdown-it'
import { buildSite, out } from './build.mjs'
import { guides } from './pages.mjs'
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
// These preview 3 additions are outside the live experiment's URL set.
const newPages = new Set(['docs/feedback.html','docs/research.html','docs/stability.html',
  'library/Trace.html','source/lang/stdlib/Trace.crk.html'])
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
    const published = !path.startsWith('downloads/') && !newPages.has(path)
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
    if (newPages.has(path)) {
      check(all,standard+restrictions,path)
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
  assert(read('docs/getting-started.md').includes(state.download.filename))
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
    assert.equal(pages.get(page.path).all.filter(n=>attr(n,'class')==='run').length,page.entries.length)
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
  assert.ok(html('llms.txt').includes('[Agent prompts](docs/prompts.html)'))
  const answer = await run(doc.find(t=>t.info==='crk').content)
  assert.ok(answer.ok,answer.error)
  assert.match(String(answer.value),/Dear Ada/)
  assert.deepEqual(answer.checks.map(c=>c.status),['Passed','Passed','Passed'])
})

test('each runnable guide fence opens the exact source in a fresh compiler and yields evidence',async ()=>{
  const programs = guides.filter(p=>p.guide).flatMap(p=>fences(p.file).filter(t=>t.info==='crk').map(t=>t.content))
  assert.deepEqual(data.lessons.map(r=>r.source),programs)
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

test('preview 3 distinguishes available milestones from plans and local feedback from website testing',()=>{
  for (const path of newPages) assert(pages.has(path),path)
  const {all} = pages.get('index.html')
  const cards = all.filter(n=>attr(n,'class')==='status-card')
  const roadmap = content(pages.get('docs/roadmap.html').all.find(n=>n.tagName==='main'))
  assert.deepEqual(cards.map(card=>content([...nodes(card)].find(n=>n.tagName==='span'))),
    ['Available today','Available today','Available today','Planned','Planned','Planned'])
  for (const [i,feature] of ['conformance','nested modules','owned tables','to-do','currency-typed money','module cards'].entries()) {
    assert.match(content(cards[i]),new RegExp('M'+i+'.*'+feature,'is'))
    assert.match(roadmap,new RegExp('M'+i+'[^\\n]*'+(i<3?'Available today':'Planned')))
  }
  assert.match(content(all.find(n=>attr(n,'class')==='answers')),/cork feedback.*off by default.*locally.*Mida/s)
})
