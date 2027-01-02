import assert from 'node:assert/strict'
import { errors } from 'playwright-core'
import { optimize } from '../mida.mjs'
import { headlineIssue, normalize } from './rules.mjs'

const optimizer = optimize.split('?')[0]
const variants = {
  cheeky:'A strict language for cheeky agents',
  sentence:'A strict language for cheeky agents who need to check every change before sharing their work with the team.',
  word:'SupercalifragilisticexpialidociousSupercalifragilisticexpialidocious'
}

export async function headlineBox(el) {
  el.getBoundingClientRect()
  await document.fonts.ready
  if (document.getElementById('abhide')) throw new Error('Hero mask still present')
  const edges = node=>{
    const {left,right,top,bottom} = node.getBoundingClientRect()
    return {left,right,top,bottom}
  }
  const root = document.documentElement
  const parent = edges(el.parentElement)
  let hidden
  for (let node=el;node;node=node.parentElement) {
    const {opacity,visibility,display} = getComputedStyle(node)
    if (Number(opacity)===0 || visibility!=='visible' || display==='none') {
      hidden = node.localName
      break
    }
  }

  // A range per text node avoids counting nested markup (and the decorative
  // SVG) twice. Do not constrain overflowing lines to the h1's layout box.
  const ranges = []
  const walker = document.createTreeWalker(el,NodeFilter.SHOW_TEXT)
  for (let node=walker.nextNode();node;node=walker.nextNode()) {
    if (!node.data.trim()) continue
    const range = document.createRange()
    range.selectNodeContents(node)
    ranges.push(range)
  }
  const lines = ()=>ranges.flatMap(range=>[...range.getClientRects()])
  const area = rects=>rects.reduce((sum,r)=>sum+r.width*r.height,0)
  const rendered = lines()
  const start = scrollY
  function hitTest() {
    for (const [index,rect] of rendered.entries()) {
      if (!rect.width || !rect.height) continue
      const left = Math.max(0,rect.left), right = Math.min(innerWidth,rect.right)
      if (left>=right) return {line:index+1,x:rect.left,y:rect.top+start,hit:'outside viewport'}
      // Range boxes include font leading beyond the first and last line.
      // Sample the inner 80% vertically, across the entire visible width.
      for (let row=1;row<=9;row++) {
        const y = rect.top+start+rect.height*row/10
        if (y<scrollY || y>=scrollY+innerHeight)
          scrollTo({top:y-innerHeight/2,behavior:'instant'})
        for (let col=0;col<20;col++) {
          const x = left+(right-left)*(col+.5)/20
          const hit = document.elementFromPoint(x,y-scrollY)
          if (!el.contains(hit)) return {line:index+1,x,y,hit:hit?.localName ?? 'outside viewport'}
        }
      }
    }
  }

  // Include non-interactive text and decorative covers in the same
  // topmost-element test. Never leave the override or scroll in screenshots.
  const pointers = new CSSStyleSheet()
  pointers.replaceSync('::before, ::after { pointer-events:auto !important }')
  // An author !important declaration can beat a universal stylesheet rule.
  const disabled = [...document.querySelectorAll('*')]
    .filter(node=>getComputedStyle(node).pointerEvents==='none')
    .map(node=>[node,node.getAttribute('style')])
  let miss
  document.adoptedStyleSheets.push(pointers)
  try {
    for (const [node] of disabled) node.style.setProperty('pointer-events','auto','important')
    miss = hitTest()
  } finally {
    for (const [node,style] of disabled) {
      if (style===null) node.removeAttribute('style')
      else node.setAttribute('style',style)
    }
    document.adoptedStyleSheets.pop()
    if (scrollY!==start) scrollTo({top:start,behavior:'instant'})
  }

  // Measure the same wrapped text without transforms, including transforms
  // on individual spans. Restore styles synchronously before the next paint.
  const unscaled = new CSSStyleSheet()
  unscaled.replaceSync('h1, h1 *, :has(h1) { transform:none !important; scale:none !important }')
  let intrinsicArea
  document.adoptedStyleSheets.push(unscaled)
  try {
    intrinsicArea = area(lines())
  } finally {
    document.adoptedStyleSheets.pop()
  }
  return {...edges(el),parent,text:el.innerText,hidden,miss,scrollY,
    area:area(rendered),intrinsicArea,intrinsicWidth:el.offsetWidth,
    documentWidth:root.scrollWidth,scrollWidth:el.scrollWidth,clientWidth:el.clientWidth}
}

async function measure(page,headline,label,record) {
  await headline.waitFor()
  const box = await headline.evaluate(headlineBox)
  const text = normalize(box.text)
  assert.ok(text,'Empty hero headline')
  if (label) assert.equal(text,variants[label],'Injected headline changed before measurement')
  record(text)
  const issue = headlineIssue(box,page.viewportSize(),text)
  if (issue) return [issue]
}

async function openHome(page,base) {
  // An async experiment script may hold the load event open.
  const response = await page.goto(base.href,{waitUntil:'domcontentloaded'})
  assert.equal(response.status(),200,'Home returned HTTP '+response.status())
  await page.locator('#abhide').waitFor({state:'detached'})
}

// Match the touch phone used by the other journeys. Touch is fixed when a
// context opens, so the phone and desktop widths need separate contexts.
export const phone = {viewport:{width:360,height:800},isMobile:true,hasTouch:true,colorScheme:'light'}
const devices = [
  [phone,[360]],
  [{viewport:{width:1440,height:900},colorScheme:'light'},[768,1000,1024,1280,1440]]
]

export async function heroes(browser,{base,check,note,monitoredPage}) {
  const original = new Map()
  for (const [device,widths] of devices) {
    // Isolate all substitutions from the experiment, even on a deployed build.
    const controlled = await browser.newContext(device)
    try {
      await controlled.route(optimizer+'*',route=>route.fulfill({contentType:'text/javascript',body:''}))
      const page = await monitoredPage(controlled)
      const headline = page.locator('h1#hero-headline')
      for (const width of widths) {
        await page.setViewportSize({width,height:device.viewport.height})
        await check('UAT-HERO-01',page,async ()=>{
          await openHome(page,base)
          return measure(page,headline,null,text=>original.set(width,text))
        })
        for (const [label,value] of Object.entries(variants)) {
          await check('UAT-HERO-03',page,async ()=>{
            await headline.evaluate((el,text)=>{el.textContent=text},value)
            return measure(page,headline,label,text=>note('UAT-HERO-03',label+' · “'+text+'”'))
          },label)
        }
      }
    } finally { await controlled.close() }

    // No routing in this context. Load at the requested width before Mida selects a variant.
    const published = await browser.newContext(device)
    try {
      const page = await monitoredPage(published)
      const id = 'UAT-HERO-02'
      let requested
      page.on('request',request=>{
        if (request.url().split('?')[0]===optimizer) requested = true
      })
      for (const width of widths) {
        await page.setViewportSize({width,height:device.viewport.height})
        await check(id,page,async ()=>{
          requested = false
          await openHome(page,base)
          const baseline = original.get(width)
          try {
            await page.waitForFunction(before=>{
              const h1 = document.querySelector('h1#hero-headline')
              return h1?.innerText.trim() && h1.innerText.replace(/\s+/g,' ').trim()!==before
            },baseline,{timeout:3000})
          } catch (e) {
            if (!(e instanceof errors.TimeoutError)) throw e
          }
          const present = await page.locator('script[src]').evaluateAll((scripts,url)=>
            scripts.some(script=>script.src.split('?')[0]===url),optimizer)
          note(id,width+'px · Mida script present: '+present+' · requested: '+requested)
          return measure(page,page.locator('h1#hero-headline'),null,text=>{
            const state = !baseline?'baseline unavailable':text===baseline?'variant not observed':'variant observed'
            note(id,width+'px · '+state+' · “'+text+'”')
          })
        })
      }
    } finally { await published.close() }
  }
}
