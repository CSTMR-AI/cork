import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { chromium } from 'playwright-core'
import { headlineIssue } from './rules.mjs'
import { headlineBox } from './heroes.mjs'
import { english } from './sweep.mjs'

let browser, page
before(async ()=>{
  browser = await chromium.launch({executablePath:process.env.CHROMIUM})
  page = await browser.newPage({viewport:{width:640,height:240}})
})
after(()=>browser?.close())

const sentence = 'A strict language for cheeky agents who need to check every change before sharing their work with the team.'
async function hero(css,text=sentence) {
  await page.setContent(`<style>
    body { margin:20px }
    section { width:400px }
    h1 { margin:0; font:40px/1.25 Arial; overflow-wrap:anywhere }
    ${css}
  </style><section><div><h1>${text}</h1></div></section>`)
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
    assert.match(issue.message,/clipped by section/)
  })
}

test('horizontal clipping includes transformed ancestors',async ()=>{
  const issue = await hero('section { width:180px; overflow-x:clip; transform:scale(.9) } div { width:400px }')
  assert.match(issue.message,/clipped by section/)
})

test('clip and clip-path cut text without changing element bounds',async ()=>{
  for (const style of ['clip-path:inset(0 0 50%)','clip-path:circle(20%)',
    'position:absolute;clip:rect(0px,400px,100px,0px)'])
    assert.match((await hero('section { '+style+' }')).message,/clipped by section/)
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
