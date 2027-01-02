// Run: node --test examples/react/react.test.mjs (needs a local Chromium).
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'

const here = fileURLToPath(new URL('.',import.meta.url))
const cork = fileURLToPath(new URL('../../lang/cork',import.meta.url))
let browser, bundle

// The sample with the controllable fake in place of the network.
const entry = `
  import { createElement, StrictMode } from 'react'
  import { createRoot } from 'react-dom/client'
  import { StockLookup } from './page.mjs'
  import { startStock } from './stock.mjs'
  import { fakeStock } from './fake-host.mjs'
  const fake = window.fake = fakeStock()
  window.apps = {started:0,stopped:0}
  const start = async ()=>{
    const app = await startStock(fake.find)
    window.apps.started++
    return {...app,stop:()=>{window.apps.stopped++; return app.stop()}}
  }
  const root = createRoot(document.getElementById('root'))
  root.render(createElement(StrictMode,null,createElement(StockLookup,{start})))
  window.unmount = ()=>root.unmount()
  window.second = ()=>{
    const node = document.body.appendChild(document.createElement('div'))
    createRoot(node).render(createElement(StockLookup,{start}))
  }
`

before(async ()=>{
  execFileSync(process.execPath,[cork,'build',here],{stdio:'pipe'})
  bundle = await build({stdin:{contents:entry,resolveDir:here},bundle:true,format:'iife',
    platform:'browser',write:false,metafile:true,define:{'process.env.NODE_ENV':'"development"'}})
  browser = await chromium.launch({executablePath:process.env.CHROMIUM})
})
after(()=>browser?.close())

async function open() {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if (m.type()==='error') errors.push(m.text())})
  await page.setContent('<div id="root"></div>')
  await page.addScriptTag({content:bundle.outputFiles[0].text})
  await page.getByLabel('Item code').waitFor()
  return {page,errors}
}
async function submit(page,code) {
  await page.getByLabel('Item code').fill(code)
  await page.getByLabel('Item code').press('Enter')
  await page.waitForFunction(()=>window.fake.calls.length)
}
const answer = (page,item)=>page.evaluate(value=>window.fake.calls.at(-1).answer(value),item)
const tea = {name:'Green tea',quantity:42}

test('nothing is asked before a submit',async ()=>{
  const {page,errors} = await open()
  await page.getByText('No lookups yet.').waitFor()
  assert.equal(await page.evaluate(()=>window.fake.calls.length),0)
  assert.deepEqual(errors,[])
})

test('loading leads to success and the lookup is listed, with one host call',async ()=>{
  const {page} = await open()
  await submit(page,'TEA-1')
  await page.getByRole('status').getByText('Looking up TEA-1').waitFor()
  assert.ok(await page.getByRole('button').isDisabled())
  await page.getByLabel('Item code').press('Enter')
  await answer(page,tea)
  await page.getByRole('status').getByText('42 in stock').waitFor()
  assert.equal(await page.getByRole('listitem').count(),1)
  assert.equal(await page.evaluate(()=>window.fake.calls.length),1)
})

test('an unknown code is a typed failure and is not listed',async ()=>{
  const {page} = await open()
  await submit(page,'TEA-9')
  await answer(page,null)
  await page.getByRole('alert').getByText('No item with code TEA-9.').waitFor()
  await page.getByText('No lookups yet.').waitFor()
})

test('a host fault hides the host message and allows a retry',async ()=>{
  const {page} = await open()
  await submit(page,'TEA-1')
  await page.evaluate(()=>window.fake.calls.at(-1).reject(new Error('token=secret')))
  await page.getByRole('alert').getByText('The lookup failed. Try again.').waitFor()
  assert.doesNotMatch(await page.locator('body').innerText(),/secret/)
  assert.ok(await page.getByRole('button').isEnabled())
})

test('a wrong shape from the host is the same fault',async ()=>{
  const {page} = await open()
  await submit(page,'TEA-1')
  await answer(page,{name:'Green tea',quantity:1.5})
  await page.getByRole('alert').getByText('The lookup failed. Try again.').waitFor()
  await page.getByText('No lookups yet.').waitFor()
})

test('unmounting aborts the pending call and a late answer renders nothing',async ()=>{
  const {page,errors} = await open()
  await submit(page,'TEA-1')
  await page.evaluate(()=>window.unmount())
  assert.ok(await page.evaluate(()=>window.fake.calls[0].signal.aborted))
  await answer(page,tea)
  await page.waitForFunction(()=>window.apps.stopped===window.apps.started)
  assert.equal(await page.locator('#root').innerHTML(),'')
  assert.deepEqual(errors,[])
})

test('StrictMode remounting leaves exactly one live application',async ()=>{
  const {page} = await open()
  // The development remount starts a second application and stops the first.
  await page.waitForFunction(()=>window.apps.started===2 && window.apps.stopped===1)
})

test('unmounting just after the host answers raises nothing',async ()=>{
  // The history read follows the answer, so try unmounting at several points between.
  for (let turns=0;turns<12;turns++) {
    const {page,errors} = await open()
    await submit(page,'TEA-1')
    await page.evaluate(async ({item,turns})=>{
      window.fake.calls[0].answer(item)
      for (let i=0;i<turns;i++) await Promise.resolve()
      window.unmount()
    },{item:tea,turns})
    await page.waitForFunction(()=>window.apps.stopped===window.apps.started)
    await page.evaluate(()=>new Promise(done=>setTimeout(done,50)))
    assert.deepEqual(errors,[],turns+' turns after the answer')
    assert.equal(await page.locator('#root').innerHTML(),'')
    await page.close()
  }
})

test('two lookups on one page label their own inputs',async ()=>{
  const {page} = await open()
  await page.evaluate(()=>window.second())
  await page.getByText('Item code').nth(1).click()
  assert.ok(await page.getByRole('textbox').nth(1).evaluate(input=>input===document.activeElement))
})

test('a long unknown code wraps on a narrow screen',async ()=>{
  const {page} = await open()
  await page.setViewportSize({width:360,height:800})
  const styles = readFileSync(here+'index.html','utf8').match(/<style>[\s\S]*<\/style>/)[0]
  await page.evaluate(html=>document.head.insertAdjacentHTML('beforeend',html),styles)
  await submit(page,'X'.repeat(50))
  await answer(page,null)
  await page.getByText('No item with code').waitFor()
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),360)
})

test('changing a copied list does not change Cork state',async ()=>{
  const { startStock } = await import('./stock.mjs')
  const { fakeStock } = await import('./fake-host.mjs')
  const fake = fakeStock()
  const app = await startStock(fake.find)
  const pending = app.lookup('TEA-1')
  await fake.called()
  fake.calls[0].answer(tea)
  await pending
  const copy = await app.recent()
  copy.length = 0
  assert.equal((await app.recent()).length,1)
  await app.stop()
})

test('the fetch adapter and the fake keep the same contract',async ()=>{
  const { fakeStock } = await import('./fake-host.mjs')
  const { fetchStock } = await import('./host.mjs')
  const { stockServer } = await import('./browser.mjs')
  const server = (await stockServer()).listen(0,'127.0.0.1')
  await new Promise(resolve=>server.once('listening',resolve))
  try {
    const real = fetchStock('http://127.0.0.1:'+server.address().port)
    const signal = new AbortController().signal
    const fake = fakeStock()
    // The fake is answered by hand with what the server would send.
    const faked = (code,callSignal)=>{
      const result = fake.find(code,callSignal)
      fake.calls.at(-1).answer(code==='TEA-1'?tea:null)
      return result
    }
    for (const find of [real,faked]) {
      assert.deepEqual(await find('TEA-1',signal),tea)
      assert.equal(await find('TEA-9',signal),null)
    }
    await assert.rejects(real('TEA-1',AbortSignal.abort()),{name:'AbortError'})
  } finally { server.close() }
})

test('the browser bundle imports no Node module or server adapter',async ()=>{
  const sample = await build({absWorkingDir:here,entryPoints:['main.mjs'],bundle:true,format:'iife',
    platform:'browser',write:false,metafile:true})
  for (const {metafile} of [bundle,sample])
    for (const path of Object.keys(metafile.inputs))
      assert.doesNotMatch(path,/^node:|browser\.mjs$|postgres|server\.mjs$/)
})
