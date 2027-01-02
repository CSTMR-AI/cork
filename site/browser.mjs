// Exercise the built product with the browser's content policy enabled.
// Network access is limited to the loopback server and local blob workers.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import axe from 'axe-core'
import { buildSite, out } from './build.mjs'
import { server } from './server.mjs'
import { counterServer } from '../examples/recipes/browser.mjs'
import { optimize } from './mida.mjs'
import { guides } from './pages.mjs'

const {download,lessons} = await buildSite()
const browser = await chromium.launch({executablePath:process.env.CHROMIUM})
const host = server(out).listen(0,'127.0.0.1')
await once(host,'listening')
const address = 'http://127.0.0.1:'+host.address().port+'/'
const errors = [], findings = new Set()

async function checkGuideList(page,lang) {
  const buttons = await page.locator('#choices button').evaluateAll(items=>items.map(b=>b.dataset.name))
  const listed = buttons.filter(name=>lessons.some(row=>row.name===name))
  assert.deepEqual(listed,lessons.filter(row=>row.lang===lang).map(row=>row.name))
  assert.ok(listed.length)
  assert.equal(await page.locator('#choices .group').nth(1).textContent(),lang==='es'?'De las guías':'From the guides')
}

async function checkCatalogNavigation(page) {
  const choices = page.locator('#choices')
  const modules = page.locator('#modules'), term = page.locator('#term')
  for (const [scenario,name,previous,initialScroll] of [
    ['module','Text.words','Text.upper'],
    ['search','Text.words','Text.upper'],
    ['example','Stock rollback','First program',60],
    ['library','Text.words','Text.upper'],
    ['library','Csv.parse','Csv.escape',0]
  ]) {
    if (scenario==='module') await modules.selectOption('Text')
    if (scenario==='search') await term.fill('text')
    const button = await choices.locator('[data-name="'+name+'"]').elementHandle()
    await button.focus()
    if (initialScroll!==undefined) await choices.evaluate((el,y)=>el.scrollTop = y,initialScroll)
    const scroll = await choices.evaluate(el=>el.scrollTop)
    if (initialScroll===undefined) assert.ok(scroll>0,scenario)
    else assert.equal(scroll,initialScroll)
    const top = await button.evaluate(el=>el.getBoundingClientRect().top)
    await page.keyboard.press('Enter')
    assert.equal(await page.locator('#title').textContent(),name)
    assert.ok(await button.evaluate(el=>el===document.activeElement && el.matches('[aria-current]')),scenario)
    // More guides appear above the unfiltered library. Keep the button in place on screen.
    if (scenario==='library') assert.equal(await button.evaluate(el=>el.getBoundingClientRect().top),top)
    else assert.equal(await choices.evaluate(el=>el.scrollTop),scroll,scenario)
    await page.keyboard.press('ArrowUp')
    assert.equal(await choices.locator('button:focus').getAttribute('data-name'),previous)
    if (scenario==='module') await modules.selectOption('')
    if (scenario==='search') await term.fill('')
    await checkGuideList(page,'en')
    await page.goBack()
    await page.locator('#category',{hasText:'De las guías'}).waitFor()
    await checkGuideList(page,'es')
  }
}

async function checkHero(page) {
  const viewport = page.viewportSize()
  const variants = {experiment:'A strict language for cheeky agents',unbroken:'Unbroken'.repeat(20)}
  const failures = []
  await page.locator('#abhide').waitFor({state:'detached'})
  for (const width of [360,768,1024,1280,1440]) {
    await page.setViewportSize({...viewport,width})
    const results = await page.locator('#hero-headline').evaluate((heading,variants)=>{
      const original = [...heading.childNodes]
      const measure = headline=>{
        const box = heading.getBoundingClientRect()
        const parent = heading.parentElement.getBoundingClientRect()
        const hero = heading.closest('.hero').getBoundingClientRect()
        return {
          headline,
          documentWidth:document.documentElement.scrollWidth,
          headingWidth:heading.scrollWidth,
          containerWidth:heading.parentElement.clientWidth,
          fits:parent.left>=hero.left && parent.right<=hero.right &&
            box.left>=parent.left && box.right<=parent.right && heading.scrollWidth<=heading.clientWidth
        }
      }
      const results = [measure('default')]
      // Experiments replace the built headline after the page loads.
      for (const [name,text] of Object.entries(variants)) {
        heading.textContent = text
        results.push(measure(name))
      }
      heading.replaceChildren(...original)
      return results
    },variants)
    for (const result of results)
      if (result.documentWidth>width || !result.fits) failures.push({width,...result})
  }
  await page.setViewportSize(viewport)
  assert.deepEqual(failures,[])
}

async function checkInlinePolicy(context) {
  const probe = await context.newPage()
  await probe.route(optimize,route=>route.fulfill({contentType:'text/javascript',body:`
    const script = document.createElement('script')
    script.textContent = 'window.inlineRan = true'
    const style = document.createElement('style')
    style.textContent = ':root { --inline-probe: applied }'
    document.head.append(script,style)
    window.probeInserted = script.isConnected && style.isConnected
  `}))
  for (const [path,allowed] of [['index.html',true],['docs/roadmap.html',false]]) {
    await probe.goto(address+path)
    const result = await probe.evaluate(()=>({
      inserted:window.probeInserted,
      script:window.inlineRan===true,
      style:getComputedStyle(document.documentElement).getPropertyValue('--inline-probe').trim()==='applied'
    }))
    assert.deepEqual(result,{inserted:true,script:allowed,style:allowed},path)
  }
  await probe.close()
}

async function inspect(page,name) {
  const {violations} = await page.evaluate(async ()=>{
    const {violations} = await window.axe.run(document,{runOnly:{type:'tag',
      values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']},resultTypes:['violations']})
    return {violations}
  })
  for (const problem of violations) {
    const node = problem.nodes[0]
    findings.add([name,problem.id,node.target.join(' '),node.failureSummary].join(' · '))
  }
}
async function size(page) {
  const problem = await page.evaluate(()=>{
    const body = document.documentElement
    const overflow = [...document.querySelectorAll('main,nav,button,h1,h2,p,.snippet-row')]
      .filter(e=>e.clientWidth && e.scrollWidth>e.clientWidth+2 && !e.classList.contains('signature'))
      .map(e=>[e.tagName,e.className,e.textContent.trim().slice(0,35),e.scrollWidth-e.clientWidth])
    return {document:body.scrollWidth-body.clientWidth,overflow}
  })
  if (problem.document>1 || problem.overflow.length) errors.push([page.url(),page.viewportSize().width,problem])
}
try {
  console.log('Chromium',browser.version())
  for (const [width,height] of [[1360,920],[1024,800],[768,910],[390,844],[320,690]]) {
    const mobile = width<=730
    const full = width===1360 || width===390
    const context = await browser.newContext({viewport:{width,height},hasTouch:mobile,isMobile:mobile,
      permissions:['clipboard-read','clipboard-write'],colorScheme:'light'})
    if (full) await context.addInitScript({content:axe.source})
    await context.route('**/*',async route=>{
      const url = route.request().url()
      if (url.startsWith(address) || url.startsWith('blob:') || url.startsWith('data:')) return route.continue()
      if (url===optimize && route.request().resourceType()==='script') return route.fulfill({contentType:'text/javascript',body:''})
      errors.push('Unexpected resource '+url)
      await route.abort()
    })
    if (width===1360) await checkInlinePolicy(context)
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    page.on('pageerror',e=>errors.push(e.message))
    page.on('console',m=>{ if (m.type()==='error') errors.push(m.text().slice(0,300)) })
    page.on('response',r=>{ if (r.status()>=400) errors.push([r.status(),r.url()]) })
    const $ = s=>page.locator(s)
    const go = async path=>{
      await page.goto(address+path)
      await page.evaluate(()=>document.fonts.ready)
      await size(page)
    }
    if (width===1360) {
      await go('playground.html')
      await checkGuideList(page,'en')
    }
    await go('')
    if (full) await inspect(page,'Home')
    if (width===1360) {
      await checkHero(page)
      for (const edge of [731,836,940,1021,1171]) {
        await page.setViewportSize({width:edge,height})
        await size(page)
        const nav = await $('.mast .nav').evaluate(el=>el.scrollWidth-el.clientWidth)
        assert.ok(nav<=1,'Navigation overflow at '+edge+'px')
      }
      await page.setViewportSize({width,height})
    }
    await $('.hero a[href="docs/prompts.html"]').click()
    await page.waitForURL('**/docs/prompts.html')
    await size(page)
    const first = $('#prompt-first'), card = $('.prompt-box').first()
    const prompt = await first.inputValue()
    assert.match(prompt,/init cards --agent/)
    assert.equal(await $('.prompt-box').count(),7)
    assert.match(await $('#prompt-rewrite').inputValue(),/^Rewrite my application in Cork\./)
    if (full) {
      await inspect(page,'Agent prompts')
      await card.locator('.prompt-copy').click()
      assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),prompt)
    }
    const changed = 'A custom rule: A/B < 3 & "C"\nNo network access.'
    await first.fill(changed)
    await size(page)
    if (full) {
      await card.locator('.prompt-copy').click()
      assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),changed)
      assert.equal(await $('.toast').textContent(),'Prompt copied')
    }
    await first.fill('')
    assert.ok(await card.locator('.prompt-copy').isDisabled())
    await card.locator('.prompt-reset').click()
    assert.equal(await first.inputValue(),prompt)
    assert.equal(await $('#prompt-review').inputValue().then(s=>s.includes(changed)),false)
    await $('.run').first().click()
    await $('.results[data-status=pass]').first().waitFor()
    assert.match(await $('.results').first().textContent(),/Dear Ada/)
    await go('')
    await $('#detect').click()
    await $('#fix').waitFor()
    assert.match(await $('#verdict').textContent(),/Line 5 · preview omits needs Printer/)
    assert.match(await $('.caught .bug').textContent(),/Printer.print/)
    await $('#fix').click()
    await $('#retry').waitFor()
    assert.match(await $('#verdict').textContent(),/Passed.*a preview stays on screen/)
    assert(!((await $('.live code').textContent()).includes('Printer.print')))
    await $('#retry').click()
    await $('#detect').waitFor()
    await $('#host-tab').click()
    assert(await $('#js-file').isVisible())
    await page.keyboard.press('ArrowLeft')
    assert(await $('#cork-file').isVisible())
    await $('.answers summary').first().click()
    assert(await $('.answers details[open] p').isVisible())
    if (full) {
      await $('.live .copy').click()
      assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),await $('.live code').textContent())
      await $('#share').click()
      assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),address+'#preview')
      await $('.theme').click()
      assert.equal(await $('html').getAttribute('data-theme'),'dark')
      await page.reload()
      assert.equal(await $('html').getAttribute('data-theme'),'dark')
      await inspect(page,'Dark home')
      await $('.theme').click()
    }
    if (mobile) {
      await $('.toggle').click()
      assert(await $('#navigation').isVisible())
      await page.keyboard.press('Escape')
      assert(!(await $('#navigation').isVisible()))
      await $('.toggle').click()
    }
    await $('#navigation a').first().click()
    await page.waitForURL('**/docs/getting-started.html')
    await size(page)
    if (full) await inspect(page,'Guide')
    await $('main nav a[hreflang="es"]').click()
    await page.waitForURL('**/docs/getting-started-es.html')
    assert.equal(await $('main [lang="es"] h1').textContent(),'Primeros pasos')
    assert.equal(await $('main .page-feedback a').count(),2)
    const spanish = await $('main [lang="es"] .edit').first().getAttribute('href')
    assert.equal(spanish,'../playground.html#Prueba%20un%20programa')
    assert.equal(await page.getByText('editor interactivo',{exact:true}).getAttribute('href'),spanish)
    await size(page)
    if (full) await inspect(page,'Guía')
    const lesson = decodeURIComponent(spanish.split('#')[1])
    const spanishSource = await $('main [lang="es"] .snippet code').first().textContent()
    await $('main [lang="es"] .edit').first().click()
    await page.waitForURL('**/playground.html#Prueba%20un%20programa')
    assert.equal(await $('#title').textContent(),lesson)
    assert.equal((await $('#code').inputValue()).trim(),spanishSource.trim())
    assert.equal(await $('#category').textContent(),'De las guías')
    assert.equal(await $('#intro').textContent(),'Primeros pasos · Haz un cambio y pulsa Run.')
    assert.equal(await $('#intro').getAttribute('lang'),'es')
    assert.match(await $('#results').textContent(),/^Ejecuta el código/)
    await checkGuideList(page,'es')
    await size(page)
    if (width===1360) await checkCatalogNavigation(page)
    if (await $('#browse').isVisible()) await $('#browse').click()
    await $('#choices button').first().click()
    await checkGuideList(page,'en')
    assert.equal(await $('#intro').getAttribute('lang'),'en')
    assert.equal(await $('#results').textContent(),'Run the code to see results here.')
    await page.goBack()
    await page.locator('#category',{hasText:'De las guías'}).waitFor()
    await checkGuideList(page,'es')
    await page.goBack()
    await $('main nav a[hreflang="en"]').click()
    await page.waitForURL('**/docs/getting-started.html')
    await $('.run').first().click()
    await $('.results[data-status=pass]').first().waitFor()
    assert.match(await $('.results').first().textContent(),/^42\nPassed/)
    const example = await $('.prose pre code').first().textContent()
    await $('.edit').first().click()
    await page.waitForURL('**/playground.html#Try%20a%20program')
    assert.equal((await $('#code').inputValue()).trim(),example.trim())
    assert.equal(await $('#choices').getByText(lesson,{exact:true}).count(),0)
    await checkGuideList(page,'en')
    await $('#run').click()
    await $('#results .pass').first().waitFor()
    await size(page)
    if (full) await inspect(page,'Playground')
    if (full) {
      await go('playground.html#2.%20Price%20the%20cards')
      await page.locator('#title',{hasText:/^Price the cards$/}).waitFor()
      assert.equal(await $('#code').inputValue(),lessons.find(row=>row.name==='Price the cards').source)
    }
    await go('docs/samples.html')
    await $('.run').first().click()
    await $('.results[data-status=pass]').first().waitFor()
    assert.match(await $('.results').first().textContent(),/^42/)
    const last = await $('.snippet:has(.run) code').last().textContent()
    await $('.edit').last().click()
    await page.waitForURL('**/playground.html#Sample%209')
    assert.equal((await $('#code').inputValue()).trim(),last.trim())
    await $('header .home').click()
    await page.waitForURL('**/index.html')
    await page.keyboard.press('Control+k')
    await $('#query').fill('round money')
    assert.match(await $('#matches a').first().textContent(),/Number.to_cents/)
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowUp')
    if (full) await inspect(page,'Search')
    await page.keyboard.press('Enter')
    await page.waitForURL('**/library/Number.html#numberto_cents')
    await size(page)
    const operation = $('.operation').filter({has:$('#numberto_cents')})
    await operation.locator('.run').click()
    await operation.locator('.results[data-status=pass]').waitFor()
    if (full) await inspect(page,'Library')
    await page.keyboard.press('/')
    await $('#query').fill('cork verify')
    await page.keyboard.press('Enter')
    await page.waitForURL('**/docs/cli.html#verify')
    await page.keyboard.press('/')
    await $('#query').fill('MISSING_EFFECT')
    await page.keyboard.press('Enter')
    await page.waitForURL('**/docs/diagnostics.html#missing_effect')
    assert.equal(await $('main .page-feedback a').count(),2)
    await size(page)
    await $('.search-trigger').click()
    await page.keyboard.press('Escape')
    assert(!(await $('#finder').isVisible()))
    await go('downloads.html')
    if (full) await inspect(page,'Downloads')
    assert.equal(await $('.artifacts a[download]').count(),download.extension?3:2)
    if (width===1360) {
      await go('docs/getting-started.html#install-in-an-application')
      const pending = page.waitForEvent('download')
      await $('.download a[download]').click()
      const packageFile = await pending
      assert.equal(packageFile.suggestedFilename(),download.filename)
      assert.equal((await stat(await packageFile.path())).size,download.size)
      assert.deepEqual(await readFile(await packageFile.path()),await readFile(join(out,'downloads',download.filename)))
    }
    if (width===320 || width===1360) {
      for (const chapter of guides.filter(g=>g.guide)) await go(chapter.path)
      await go('docs/spec.html')
      await go('library/index.html')
    }
    if (width===390) {
      await go('docs/cli.html')
      await $('.mobile-nav summary').click()
      await $('.mobile-nav nav a').first().click()
      await page.waitForURL('**/docs/getting-started.html')
    }
    console.log(width+'px · navigation, exercises, search and examples checked')
    await context.close()
  }
  const counter = (await counterServer()).listen(0,'127.0.0.1')
  try {
    await once(counter,'listening')
    const page = await browser.newPage()
    page.setDefaultTimeout(8000)
    page.on('pageerror',e=>errors.push(e.message))
    await page.goto('http://127.0.0.1:'+counter.address().port+'/')
    for (const n of [0,1]) await page.getByRole('button',{name:'Count '+n}).click()
    await page.getByRole('button',{name:'Count 2'}).waitFor()
    await page.close()
    console.log('React counter synchronized with the Cork provider')
  } finally {
    counter.close()
  }
  for (const error of findings) console.error(error)
  assert.deepEqual(errors,[])
  assert.equal(findings.size,0,'Resolve accessibility findings above')
  console.log('Cork site browser checks passed')
} finally {
  host.close()
  await browser.close()
}
