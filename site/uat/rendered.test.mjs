import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { chromium } from 'playwright-core'
import { headlineIssue, releaseContent } from './rules.mjs'
import { headlineBox, phone } from './heroes.mjs'
import { contentWidths, english, sweep } from './sweep.mjs'

let browser, page
before(async ()=>{
  browser = await chromium.launch({executablePath:process.env.CHROMIUM})
  page = await browser.newPage({viewport:{width:640,height:240}})
})
after(()=>browser?.close())

const sentence = 'A strict language for cheeky agents who need to check every change before sharing their work with the team.'
async function hero(css,text=sentence,overlay='') {
  await page.setContent(`<style>
    body { margin:20px }
    section { width:400px }
    h1 { margin:0; font:40px/1.25 Arial; overflow-wrap:anywhere }
    ${css}
  </style><section><div><h1>${text}</h1></div></section>${overlay}`)
  const box = await page.locator('h1').evaluate(headlineBox)
  return headlineIssue(box,page.viewportSize(),text)
}

test('normal headline fits',async ()=>{
  assert.equal(await hero('','Read a program'),undefined)
})

test('ordinary page scrolling reveals the full wrapped headline',async ()=>{
  assert.equal(await hero('html { overflow-y:auto }'),undefined)
  assert.ok(await page.evaluate(()=>document.querySelector('h1').getBoundingClientRect().bottom>innerHeight))
})

for (const overflow of ['hidden','clip','auto','scroll']) {
  test(overflow+' ancestor clips wrapped text even when the h1 fits',async ()=>{
    const issue = await hero(`section { height:100px; overflow:${overflow} } div,h1 { height:100% }`)
    assert.match(issue.message,/hit test missed/)
  })
}

test('paint containment clips lines even with visible overflow',async ()=>{
  const issue = await hero('section { height:100px; contain:paint } div,h1 { height:100% }')
  assert.match(issue.message,/hit test missed/)
})

test('a fixed-height h1 cannot clip its own lines',async ()=>{
  assert.match((await hero('h1 { height:100px; overflow:hidden }')).message,/hit test missed/)
})

test('a foreground box blocks even a small part of one line',async ()=>{
  for (const events of ['auto','none']) {
    const issue = await hero(`section::after { content:""; position:absolute; z-index:1;
      left:50px; top:30px; width:40px; height:22px; background:white; pointer-events:${events} }`)
    assert.match(issue.message,/hit test missed/)
  }
})

test('a covering element wins the hit test even if the headline is underneath',async ()=>{
  const issue = await hero('aside { position:fixed; inset:0; background:white; z-index:2 }',
    'Covered','<aside style="pointer-events:none !important"></aside>')
  assert.match(issue.message,/hit test missed.*aside/)
  assert.equal(await page.locator('aside').getAttribute('style'),'pointer-events:none !important')
})

test('non-interactive headline text remains visible and measurement restores the page',async ()=>{
  assert.equal(await hero('h1 { pointer-events:none !important }'),undefined)
  assert.deepEqual(await page.locator('h1').evaluate(el=>[scrollY,getComputedStyle(el).pointerEvents]),[0,'none'])
})

test('opacity and visibility apply along the whole headline path',async ()=>{
  for (const css of ['h1 { opacity:0 }','section { opacity:0 }',
    'section { visibility:hidden } h1 { visibility:visible }','div { display:none }'])
    assert.match((await hero(css)).message,/hidden/)
})

test('horizontal clipping includes transformed ancestors',async ()=>{
  const issue = await hero('section { width:180px; overflow-x:clip; transform:scale(.9) } div { width:400px }')
  assert.match(issue.message,/hit test missed/)
})

test('clip and clip-path cut text without changing element bounds',async ()=>{
  for (const style of ['clip-path:inset(0 0 50%)','clip-path:circle(20%)',
    'position:absolute;clip:rect(0px,400px,100px,0px)'])
    assert.match((await hero('section { '+style+' }')).message,/hit test missed/)
  assert.equal(await hero('section { clip-path:inset(0) }'),undefined)
})

test('a transform can collapse a wide layout box',async ()=>{
  for (const scale of [.001,.01])
    assert.match((await hero(`h1 { transform:scaleX(${scale}) }`)).message,/collapsed h1 width/)
})

test('a transformed text run can shrink inside a normal h1',async ()=>{
  const issue = await hero('span { display:inline-block; transform:scaleX(.25) }','<span>Read a program</span>')
  assert.match(issue.message,/intrinsic text area/)
})

test('the phone context applies styles for touch screens',async ()=>{
  const context = await browser.newContext(phone)
  try {
    const tab = await context.newPage()
    await tab.setContent(`<meta name="viewport" content="width=device-width"><style>
      @media(pointer:coarse) { h1 { max-height:1em; overflow:hidden } }
    </style><section><h1>${sentence}</h1></section>`)
    const box = await tab.locator('h1').evaluate(headlineBox)
    assert.match(headlineIssue(box,tab.viewportSize(),sentence).message,/hit test missed/)
  } finally { await context.close() }
})

test('release checks count only badges and cards a reader can see',async ()=>{
  for (const [style,badges,cards] of [['',2,1],['display:none',1,1],['visibility:hidden',1,1],['opacity:0',1,1]]) {
    await page.setContent(`<style>.status-note .status { ${style} }</style>
      <p class="status-note">Developer preview 1 · <span class="status available">Available today</span></p>
      <section class="status-band"><p class="eyebrow">Developer preview 1</p><p class="measure">M0 to M0 are available</p>
        <div class="status-card"><h3>M0 · A</h3><span class="status available">Available today</span></div></section>`)
    const data = await page.evaluate(releaseContent)
    assert.equal(data.badges.length,badges,style)
    assert.equal(data.cards.length,cards,style)
    assert.equal(data.badges.filter(([owner])=>owner==='preview').length,badges-1,style)
  }
})

test('a one-pixel layout width also fails',async ()=>{
  assert.match((await hero('h1 { width:1px }','Hi')).message,/collapsed h1 width/)
})

test('English scan reads client-rendered instructions, summaries and chips',async ()=>{
  for (const id of ['intro','results','next']) {
    await page.setContent(`<html lang="en"><body><div id="${id}"></div>
      <script>requestAnimationFrame(()=>document.querySelector('div').innerHTML =
        '<button>Haz un <strong>cambio</strong> y pulsa Run.</button>')</script></body></html>`)
    await assert.rejects(english(page),/Spanish on an English page/)
  }
})

test('English scan skips hidden text, code, scripts and translation links',async ()=>{
  await page.setContent(`<html lang="en"><body>
    <a hreflang="es" href="docs/getting-started-es.html">Español</a>
    <p hidden>Haz un cambio y pulsa Run.</p>
    <div style="display:none">La firma indica qué recibe</div>
    <pre><code>Prueba un programa</code></pre><code>Descargar Cork</code>
    <script type="application/json">"De las guías"</script>
    <p>Run the program to see the answer.</p></body></html>`)
  await english(page)
  assert.match(await page.locator('body').innerText(),/Español/)
})

test('the sweep catches Spanish in every mobile menu, new links to a missing page and width-specific links',async ()=>{
  const base = new URL('https://fixture.test/')
  const context = await browser.newContext()
  const failures = [], visits = [], errors = []
  try {
    await context.route('**/*',route=>{
      const path = new URL(route.request().url()).pathname
      if (path==='/menu-only.html') return route.fulfill({status:404,contentType:'text/html',body:'Missing'})
      if (path==='/examples/recipes/') return route.fulfill({status:404,body:'Missing'})
      const chapters = ['/docs/getting-started.html','/docs/language.html','/docs/prompts.html','/library/index.html']
        .map(url=>`<a href="${url}?from=menu" ${path===url?'aria-current="page"':''}>Chapter</a>`).join('')
      const label = path==='/docs/language.html'?'Primeros pasos':'Documentation menu'
      // Visible only while the compact top menu or the playground drawer is open.
      const note = path==='/docs/prompts.html'?'<span class="compact">Primeros pasos</span>':''
      return route.fulfill({contentType:'text/html',body:`<!doctype html><html lang="en">
        <style>.mobile-nav,.toggle,.compact,#browse { display:none }
          @media(max-width:500px) {
            .side,#navigation { display:none }
            .mobile-nav,.toggle,.compact,#browse,.open #navigation,.open #catalog { display:block }
            #catalog { display:none }
          }
        </style><header><button class="toggle">Menu</button><nav id="navigation">${note}
          <a href="/docs/getting-started.html">Docs</a><a href="/docs/prompts.html">Prompts</a>
          <a href="/library/index.html">Library</a><a href="/playground.html">Playground</a>
          <a href="/downloads.html">Downloads</a>
        </nav></header>
        <div class="side"><nav>${chapters}</nav></div>
        <details class="mobile-nav"><summary>${label}</summary><nav>${chapters}</nav></details>
        ${path==='/playground.html'?`<button id="browse">Browse</button>
          <aside id="catalog">Lessons <span class="compact">Primeros pasos</span></aside>`:''}
        ${path==='/downloads.html'?'<a href="/examples/recipes/">Recipes</a><a href="/docs/prompts.html?from=downloads">Prompts</a>':''}
        <main><p id="intro">Try</p><p id="results">Run</p><div id="next"><button>Next</button></div></main>
        <script>
          const head = document.querySelector('header')
          document.querySelector('.toggle').onclick = ()=>{
            head.classList.toggle('open')
            if (location.pathname==='/library/index.html')
              document.querySelector('#navigation').insertAdjacentHTML('beforeend','<a href="/menu-only.html">New</a>')
          }
          const browse = document.querySelector('#browse')
          if (browse) browse.onclick = ()=>document.body.classList.add('open')
          onkeydown = e=>{ if (e.key==='Escape') for (const el of [head,document.body]) el.classList.remove('open') }
          if (location.pathname==='/' && innerWidth===768) {
            console.error('tablet')
            requestAnimationFrame(()=>requestAnimationFrame(()=>
              document.body.insertAdjacentHTML('beforeend','<a href="/tablet.html">More</a>')))
          }
        </script></html>`})
    })
    const pages = await Promise.all(contentWidths.map(async width=>{
      const tab = await context.newPage()
      tab.setDefaultTimeout(1500)
      tab.on('console',msg=>errors.push([tab.viewportSize().width,msg.text()]))
      await tab.setViewportSize({width,height:800})
      return tab
    }))
    const check = async (id,tab,task)=>{
      const width = tab.viewportSize().width
      try {
        for (const error of await task() || [])
          failures.push([id,width,error.message ?? error,error.page ?? new URL(tab.url()).pathname])
      } catch (e) { failures.push([id,width,e.message,new URL(tab.url()).pathname]) }
      visits.push([id,width,new URL(tab.url()).pathname])
    }
    await sweep(pages,{base,check,report:{}})
    const issue = 'Spanish on an English page near “primeros pasos”'
    const links = failures.filter(([id])=>id.startsWith('UAT-LINKS'))
    // Only the phone menu adds the new link. Every width then loads it.
    assert.deepEqual([...new Set(links.map(([id,,message,path])=>[id,message,path].join(' · ')))].sort(),[
      'UAT-LINKS-01 · /downloads.html → /examples/recipes/ is missing · /downloads.html',
      'UAT-LINKS-01 · /library/index.html → /menu-only.html HTTP 404 · /menu-only.html',
      'UAT-LINKS-02 · examples/recipes/ returned HTTP 404 · /examples/recipes/'])
    // Some pages are also visited through a link with a query.
    const other = failures.filter(failure=>!links.includes(failure)).map(f=>f.join(' · '))
    assert.deepEqual([...new Set(other)].sort(),['/docs/language.html','/docs/prompts.html','/playground.html']
      .map(path=>['UAT-LANG-01',360,issue,path].join(' · ')))
    // The fixture also loads a deliberately missing page.
    assert.deepEqual(errors.filter(([,text])=>!text.includes('404 (Not Found)')),[[768,'tablet']])
    for (const [id,path] of [['UAT-LANG-01','/docs/language.html'],['UAT-NAV-01','/docs/language.html'],
      ['UAT-LINKS-01','/tablet.html'],['UAT-LAYOUT-01','/tablet.html']]) {
      const observed = [...new Set(visits.filter(([key,,url])=>key===id && url===path).map(([,width])=>width))]
      assert.deepEqual(observed.sort((a,b)=>b-a),[1440,1280,1024,768,360])
    }
  } finally { await context.close() }
})
