import assert from 'node:assert/strict'
import { glob } from 'node:fs/promises'
import { chapterPaths, spanishInEnglish, overflow } from './rules.mjs'

export const contentWidths = [1440,1280,1024,768,360]

async function navigation(page,base,menus) {
  const $ = selector=>page.locator(selector)
  const toggle = await $('.toggle').isVisible()
  if (toggle) await $('.toggle').click()
  const top = $('#navigation')
  await top.waitFor()
  for (const [name,path] of Object.entries({
    Docs:'docs/getting-started.html',Prompts:'docs/prompts.html',Library:'library/index.html',
    Playground:'playground.html',Downloads:'downloads.html'
  })) {
    const link = top.getByRole('link',{name,exact:true})
    assert.ok(await link.isVisible(),name+' link hidden or missing')
    assert.equal(await link.evaluate(a=>a.href),new URL(path,base).href)
  }
  if (toggle) {
    await page.keyboard.press('Escape')
    await top.waitFor({state:'hidden'})
  }
  // The chapter menu collapses at a wider breakpoint than the top bar.
  const summary = $('.mobile-nav summary')
  const compact = await summary.isVisible()
  if (compact) await summary.click()
  const side = $(compact?'.mobile-nav nav':'.side nav')
  await side.waitFor()
  const chapters = await side.locator('a').evaluateAll(links=>links.map(a=>({
    href:a.href,current:a.getAttribute('aria-current')==='page',visible:!!a.innerText.trim() && !!a.getClientRects().length
  })))
  assert.ok(chapters.length>1 && chapters.every(c=>c.visible),'Missing or hidden chapters')
  const plain = href=>href.replace(/[?#].*/,'')
  const current = chapters.filter(c=>c.current).map(c=>plain(c.href))
  const url = plain(page.url())
  assert.deepEqual(current,url.endsWith('/docs/starter-guide.html')?[]:[url],'Wrong active chapter')
  const section = url.startsWith(new URL('library/',base).href)?'library':'docs'
  const links = chapters.map(c=>plain(c.href))
  const paths = section==='docs'?chapterPaths(base,url,links):links
  if (!menus.has(section)) menus.set(section,paths)
  assert.deepEqual(paths,menus.get(section),'Chapter links differ from the '+section+' menu')
}

export async function english(page) {
  await page.waitForLoadState('load')
  if (new URL(page.url()).pathname.endsWith('playground.html'))
    await page.locator('main:has(#intro:not(:empty)):has(#results:not(:empty)):has(#next button)').waitFor()
  const {lang,text} = await page.evaluate(async ()=>{
    await document.fonts.ready
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
    // innerText needs the connected, styled document. Mask code and the
    // translation links just for this read, preserving the page layout.
    const mask = new CSSStyleSheet()
    mask.replaceSync(`pre,code,textarea,a[hreflang="es"],a[href$="getting-started-es.html"],
      #choices button[data-name="Prueba un programa"] { visibility:hidden !important }`)
    document.adoptedStyleSheets.push(mask)
    try {
      return {lang:document.documentElement.lang,text:document.body.innerText}
    } finally {
      document.adoptedStyleSheets.pop()
    }
  })
  assert.equal(lang,'en')
  const phrase = spanishInEnglish(text)
  if (phrase) throw new Error('Spanish on an English page near “'+phrase+'”')
}

// The compact top menu and the playground drawer are hidden at rest. Inspect the
// page as loaded, then again with each of them open, since opening one can reveal
// or create content. Leave a failing panel open for the screenshot.
export async function eachState(page,inspect) {
  await inspect()
  for (const [button,panel] of [['.toggle','#navigation'],['#browse','#catalog']]) {
    const open = page.locator(button)
    if (!await open.isVisible()) continue
    await open.click()
    await page.locator(panel).waitFor()
    await inspect()
    await page.keyboard.press('Escape')
    await page.locator(panel).waitFor({state:'hidden'})
  }
}

async function layout(page,width) {
  const scrollWidth = await page.evaluate(()=>document.documentElement.scrollWidth)
  const issue = overflow(width,scrollWidth)
  if (issue) return [issue]
}

export async function sweep(pages,{base,local,check,report}) {
  const linkId = 'UAT-LINKS-01'
  const recipes = new URL('examples/recipes/',base).href
  const pending = new Map()
  const menus = new Map()
  const add = (href,from)=>{
    const url = new URL(href,base)
    url.hash = ''
    if (url.origin===base.origin && !pending.has(url.href)) pending.set(url.href,from)
  }
  const collect = async page=>{
    const from = new URL(page.url()).pathname
    const links = await page.evaluate(async ()=>{
      await document.fonts.ready
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
      return [...document.querySelectorAll('a[href],link[rel=alternate][href]')].map(el=>el.href)
    })
    for (const link of links) add(link,from)
  }
  for (const path of ['','docs/getting-started.html','library/index.html','playground.html','downloads.html'])
    add(path,'site root')
  if (local) for await (const file of glob('**/*.html',{cwd:'dist'})) add(file,'dist')

  // Probe separately so a known 404 cannot hide another broken link or
  // produce an unrelated browser console failure.
  const desktop = pages.find(page=>page.viewportSize().width===1440)
  const probe = await desktop.context().newPage()
  let recipesMissing = false
  try {
    await probe.setViewportSize(desktop.viewportSize())
    await check('UAT-LINKS-02',probe,async ()=>{
      const response = await probe.goto(recipes,{waitUntil:'domcontentloaded'})
      recipesMissing = response.status()!==200
      if (response.request().redirectedFrom()) throw new Error('examples/recipes/ redirected')
      if (response.status()!==200) return ['examples/recipes/ returned HTTP '+response.status()]
      add(recipes,'direct probe')
    })
  } finally { await probe.close() }

  report.pages = 0
  report.widths = pages.map(page=>page.viewportSize().width)
  for (const [href,from] of pending) {
    const url = new URL(href)
    const source = from+' → '+url.pathname
    // The known 404 covers the direct probe only. A page linking there is broken.
    if (href===recipes && recipesMissing) {
      await check(linkId,desktop,()=>[{message:source+' is missing',page:from}],null)
      continue
    }
    const html = /(?:\/|\.html?|\/[^/.]+)$/i.test(url.pathname)
    if (!html) {
      await check(linkId,desktop,async ()=>{
        const response = await desktop.request.get(href,{maxRedirects:0,timeout:20000})
        await response.dispose()
        if (response.status()!==200) return [{message:source+' HTTP '+response.status(),page:from}]
      },null)
      continue
    }

    // Navigate at each width so startup scripts, console listeners and
    // late discoveries all get the same coverage as CSS media queries.
    const home = href===base.href
    const docs = /^(docs|library)\//.test(url.pathname.slice(base.pathname.length))
    const sample = url.pathname.endsWith('/docs/getting-started.html')
    const inspected = await Promise.all(pages.map(async page=>{
      const {width} = page.viewportSize()
      let loaded = false
      await check(linkId,page,async ()=>{
        const response = await page.goto(href,{waitUntil:'domcontentloaded'})
        if (response.request().redirectedFrom()) return [source+' redirected']
        if (response.status()!==200) return [source+' HTTP '+response.status()]
        await page.locator('#abhide').waitFor({state:'detached'})
        loaded = true
        await collect(page)
      },home)
      if (!loaded) return false
      await check('UAT-LAYOUT-01',page,()=>layout(page,width),home)
      if (docs) await check('UAT-NAV-01',page,()=>navigation(page,base,menus),sample)
      const translated = url.pathname.endsWith('/docs/getting-started-es.html')
      await check(translated?linkId:'UAT-LANG-01',page,()=>eachState(page,async ()=>{
        await collect(page)
        if (!translated) await english(page)
      }),home)
      return true
    }))
    if (!inspected.some(Boolean)) continue
    report.pages++
    if (report.pages%40===0) console.log('Inspected',report.pages,'pages')
  }
  report.links = pending.size+(pending.has(recipes)?0:1)
}
