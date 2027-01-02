import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { chromium } from 'playwright-core'
import { server } from '../server.mjs'
import { optimize } from '../mida.mjs'
import { assess, midaUnavailable } from './rules.mjs'
import { journeys } from './journeys.mjs'
import { heroes, phone } from './heroes.mjs'
import { contentWidths, sweep } from './sweep.mjs'

const local = !process.env.BASE_URL
const output = 'uat-report'
// Screenshots from an earlier run would look like evidence for this one.
await rm(output,{recursive:true,force:true})
await mkdir(output+'/screenshots',{recursive:true})
const spec = await readFile(new URL('UATS.md',import.meta.url),'utf8')
const results = [...spec.matchAll(/^\| (UAT-[A-Z]+-\d+) \|/gm)].map(([,id])=>({
  id,checks:0,failures:[],notes:[],screenshots:[]
}))
const report = {timestamp:new Date().toISOString(),results}
try {
  report.runnerCommit = execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim()
} catch { /* A site checkout can be an extracted archive. */ }

function result(id) {
  const row = results.find(r=>r.id===id)
  if (!row) throw new Error('Undocumented UAT '+id)
  return row
}
function fail(id,page,issue) {
  const {message:detail,signature,page:source} = typeof issue==='string'?{message:issue}:issue
  const message = stripVTControlCharacters(detail)
  // A probe made without loading a page names the page that links to it.
  const path = source ?? new URL(page.url()).pathname
  console.log(id,path,page.viewportSize().width,message.split('\n')[0].slice(0,150))
  result(id).failures.push({page:path,width:page.viewportSize().width,message,signature})
}
function note(id,message) {
  const notes = result(id).notes
  const existing = notes.find(n=>n.message===message)
  if (existing) existing.count++
  else notes.push({message,count:1})
}
const consoleId = 'UAT-CONSOLE-01'
async function monitoredPage(context) {
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  page.setDefaultNavigationTimeout(25000)
  result(consoleId).checks++
  page.on('pageerror',e=>fail(consoleId,page,e.message))
  page.on('console',m=>{
    if (m.type()!=='error') return
    const url = m.location().url
    // Browser resource errors have no JS arguments. Never excuse console.error(...) or pageerror.
    if (!m.args().length && midaUnavailable(url,m.text(),new URL(report.target).origin)) {
      const {origin,pathname} = new URL(url)
      const endpoint = pathname==='/init/uuid'?origin+pathname:origin
      note(consoleId,'Mida unavailable · '+endpoint+' · '+m.text())
    } else fail(consoleId,page,url.split('?')[0]+' '+m.text().slice(0,300))
  })
  return page
}
async function shot(id,page,label='') {
  const row = result(id)
  const file = `screenshots/${id}-${page.viewportSize().width}${label?'-'+label:''}.png`
  if (row.screenshots.includes(file)) return
  try {
    await page.screenshot({path:output+'/'+file,animations:'disabled'})
    row.screenshots.push(file)
  } catch (e) { fail(id,page,'Screenshot failed. '+e.message) }
}
async function check(id,page,task,capture=true) {
  const row = result(id)
  row.checks++
  // Widths run in parallel, so count this check's failures rather than the row's.
  let failed = false
  try {
    const errors = await task()
    for (const issue of errors || []) { failed = true; fail(id,page,issue) }
  } catch (e) { failed = true; fail(id,page,e.message) }
  if (capture) await shot(id,page,typeof capture==='string'?capture:'')
  else if (failed && capture!==null) await shot(id,page,'failure')
}

async function writeReport() {
  for (const row of results) {
    if (!row.checks) row.failures.push({message:'Journey did not run'})
    if (!row.screenshots.length) row.failures.push({message:'Missing screenshot'})
    row.status = row.failures.length?'fail':'pass'
    const {policy,missing} = assess(row.id,row.failures,report.target && new URL(report.target).pathname)
    row.policy = policy
    for (const {page,width,signature} of missing) {
      const symptom = typeof signature==='string'?signature:JSON.stringify(signature)
      const warning = `Review known-failures.json · ${page} · ${width}px · did not reproduce · ${symptom}`
      console.warn(row.id,warning)
      note(row.id,warning)
    }
  }
  const total = results.length
  const passed = results.filter(r=>r.status==='pass').length
  const blocking = results.filter(r=>r.policy==='blocking').length
  report.totals = {total,passed,failed:total-passed,known:total-passed-blocking,blocking}
  const lines = ['# Cork website acceptance run','',
    ...(report.error?['Run error · '+report.error,'']:[]),
    'Target '+(report.target || 'unavailable'),'','Build '+(report.build || 'unavailable'),'',
    'Runner '+(report.runnerCommit || 'unavailable')+' · Chromium '+(report.chromium || 'unavailable')+' · '+report.timestamp,'',
    `${report.pages || 0} pages · ${report.links || 0} internal destinations`,'',
    `${total} journeys · ${passed} passed · ${total-passed} failed · ${total-passed-blocking} known · ${blocking} blocking`,'',
    '| ID | Result | Policy | Screenshots |','| --- | --- | --- | --- |']
  for (const row of results) {
    const links = row.screenshots.map(s=>'['+s.slice(('screenshots/'+row.id+'-').length,-4)+']('+s+')')
    lines.push(`| ${row.id} | ${row.status} | ${row.policy} | ${links.join(' ')} |`)
  }
  for (const row of results.filter(r=>r.failures.length || r.notes.length)) {
    lines.push('','## '+row.id,'')
    for (const n of row.notes) lines.push('- Note · '+n.message.replaceAll('<','&lt;')+(n.count>1?' × '+n.count:''))
    for (const f of row.failures) {
      const where = f.page?f.page+' · '+f.width+'px · ':''
      lines.push('- '+where+f.message.replace(/\s+/g,' ').replaceAll('<','&lt;'))
    }
  }
  await writeFile(output+'/report.json',JSON.stringify(report,null,2)+'\n')
  await writeFile(output+'/report.md',lines.join('\n')+'\n')
  console.log(report.totals,output+'/report.md')
  if (blocking) process.exitCode = 1
}

let host, browser
try {
  if (local) {
    await readFile('dist/.cork-docs').catch(()=>{throw new Error('Build dist with node site/build.mjs first.')})
    host = server(resolve('dist')).listen(0,'127.0.0.1')
    await once(host,'listening')
  }
  const input = local?'http://127.0.0.1:'+host.address().port+'/':process.env.BASE_URL
  if (!URL.canParse(input)) throw new Error('Invalid BASE_URL')
  const base = new URL(input)
  if (!['http:','https:'].includes(base.protocol) || base.username || base.password || base.search || base.hash)
    throw new Error('Expected an HTTP(S) site root without credentials, query or fragment.')
  if (!base.pathname.endsWith('/')) base.pathname+='/'
  report.target = base.href
  browser = await chromium.launch({executablePath:process.env.CHROMIUM})
  report.chromium = browser.version()
  console.log('Testing',base.href,'in Chromium',report.chromium)
  const suite = {base,local,check,shot,report,note,monitoredPage}
  await heroes(browser,suite)
  const pages = []
  for (const width of contentWidths) {
    const context = await browser.newContext(width===360?phone:{viewport:{width,height:900},colorScheme:'light'})
    await context.grantPermissions(['clipboard-read','clipboard-write'],{origin:base.origin})
    if (local) await context.route(optimize,r=>r.fulfill({contentType:'text/javascript',body:''}))
    const page = await monitoredPage(context)
    pages.push(page)
    // Clipboard interactions share the system clipboard. Run them serially.
    await journeys(page,suite)
    await shot(consoleId,page)
    console.log('Completed interactions at '+width+'px')
  }
  await sweep(pages,suite)
  for (const page of pages) await page.context().close()
} catch (error) {
  report.error = stripVTControlCharacters(error.message).split('\n')[0]
  throw error
} finally {
  host?.close()
  await browser?.close()
  await writeReport()
}
