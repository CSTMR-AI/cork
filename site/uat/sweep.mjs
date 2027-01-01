import assert from 'node:assert/strict'
import { glob } from 'node:fs/promises'
import { spanishInEnglish, overflow, headlineFits } from './rules.mjs'

const desktop = 1440
const mobile = 360
async function navigation(page,base,menus) {
  const compact = page.viewportSize().width===mobile
  const $ = selector=>page.locator(selector)
  if (compact) await $('.toggle').click()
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
  if (compact) {
    await page.keyboard.press('Escape')
    await top.waitFor({state:'hidden'})
    await $('.mobile-nav summary').click()
  }
  const side = $(compact?'.mobile-nav nav':'.side nav')
  await side.waitFor()
  const chapters = await side.locator('a').evaluateAll(links=>links.map(a=>({
    href:a.href,current:a.getAttribute('aria-current')==='page',visible:!!a.innerText.trim() && !!a.getClientRects().length
  })))
  assert.ok(chapters.length>1 && chapters.every(c=>c.visible),'Missing or hidden chapters')
  const current = chapters.filter(c=>c.current).map(c=>c.href)
  const url = page.url()
  assert.deepEqual(current,url.endsWith('/docs/starter-guide.html')?[]:[url],'Wrong active chapter')
  const section = url.startsWith(new URL('library/',base).href)?'library':'docs'
  const paths = chapters.map(c=>c.href.replace('/getting-started-es.html','/getting-started.html'))
  if (!menus.has(section)) menus.set(section,paths)
  assert.deepEqual(paths,menus.get(section),'Chapter links differ from the '+section+' menu')
}

async function english(page) {
  const {lang,text} = await page.evaluate(()=>{
    const body = document.body.cloneNode(true)
    body.querySelectorAll('pre,code,script,style,template,textarea,a[href$="getting-started-es.html"],#choices button[data-name="Prueba un programa"]').forEach(e=>e.remove())
    return {lang:document.documentElement.lang,text:body.textContent}
  })
  assert.equal(lang,'en')
  const phrase = spanishInEnglish(text)
  if (phrase) throw new Error('Spanish on an English page near “'+phrase+'”')
}

async function layout(page,width) {
  const scrollWidth = await page.evaluate(()=>document.documentElement.scrollWidth)
  const issue = overflow(width,scrollWidth)
  if (issue) return [issue]
}
async function hero(page) {
  const measurements = await page.locator('#hero-headline').evaluate(el=>{
    const {left,right,top,bottom} = el.getBoundingClientRect()
    return {scrollWidth:el.scrollWidth,clientWidth:el.clientWidth,left,right,top,bottom}
  })
  if (!headlineFits(measurements,page.viewportSize()))
    return ['Headline does not fit '+JSON.stringify(measurements)]
}

export async function sweep(page,{base,local,check,shot,report}) {
  const linkId = 'UAT-LINKS-01'
  const recipes = new URL('examples/recipes/',base).href
  const pending = new Map()
  const menus = new Map()
  const add = (href,from)=>{
    const url = new URL(href,base)
    url.hash = ''
    if (url.origin===base.origin && !pending.has(url.href)) pending.set(url.href,from)
  }
  for (const path of ['','docs/getting-started.html','library/index.html','playground.html','downloads.html'])
    add(path,'site root')
  if (local) for await (const file of glob('**/*.html',{cwd:'dist'})) add(file,'dist')

  // Probe separately so a known 404 cannot hide another broken link or
  // produce an unrelated browser console failure.
  const probe = await page.context().newPage()
  try {
    await check('UAT-LINKS-02',probe,async ()=>{
      const response = await probe.goto(recipes)
      if (response.request().redirectedFrom()) throw new Error('examples/recipes/ redirected')
      if (response.status()!==200) return ['examples/recipes/ returned HTTP '+response.status()]
      add(recipes,'direct probe')
    })
  } finally { await probe.close() }

  report.pages = 0
  const widths = [desktop,1280,1024,768,mobile]
  report.widths = widths
  for (const [href,from] of pending) {
    const url = new URL(href)
    if (href===recipes && from!=='direct probe') continue
    const html = /(?:\/|\.html?|\/[^/.]+)$/i.test(url.pathname)
    let loaded = false
    await check(linkId,page,async ()=>{
      const source = from+' → '+url.pathname
      if (!html) {
        const response = await page.request.get(href,{maxRedirects:0,timeout:20000})
        await response.dispose()
        if (response.status()!==200) return [source+' HTTP '+response.status()]
        return
      }
      await page.setViewportSize({width:desktop,height:900})
      const response = await page.goto(href)
      if (response.request().redirectedFrom()) return [source+' redirected']
      if (response.status()!==200) return [source+' HTTP '+response.status()]
      await page.locator('#abhide').waitFor({state:'detached'})
      await page.evaluate(()=>document.fonts.ready)
      loaded = true
      report.pages++
      const links = await page.locator('a[href],link[rel=alternate][href]').evaluateAll(list=>list.map(el=>el.href))
      for (const link of links) add(link,url.pathname)
    },false)
    if (!loaded) continue
    const home = href===base.href
    const docs = /^(docs|library)\//.test(url.pathname.slice(base.pathname.length))
    const sample = url.pathname.endsWith('/docs/getting-started.html')
    if (!url.pathname.endsWith('/docs/getting-started-es.html'))
      await check('UAT-LANG-01',page,()=>english(page),home)
    if (home) await shot(linkId,page)
    for (const width of home?[...widths,1000]:widths) {
      if (width!==desktop) await page.setViewportSize({width,height:width===mobile?800:900})
      await page.evaluate(async ()=>{
        document.documentElement.getBoundingClientRect()
        await document.fonts.ready
      })
      if (width!==1000) await check('UAT-LAYOUT-01',page,()=>layout(page,width),home)
      if (home) await check('UAT-HERO-01',page,()=>hero(page))
      if (docs && (width===desktop || width===mobile))
        await check('UAT-NAV-01',page,()=>navigation(page,base,menus),sample)
    }
    if (report.pages%40===0) console.log('Inspected',report.pages,'pages')
  }
  report.links = pending.size+(pending.has(recipes)?0:1)
}
