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
  const edges = node=>{
    const {left,right,top,bottom} = node.getBoundingClientRect()
    return {left,right,top,bottom}
  }
  const root = document.documentElement
  const parent = edges(el.parentElement)
  const ancestors = []
  const clips = new Set()
  const bounds = {left:Math.max(0,parent.left),right:Math.min(innerWidth,parent.right),
    top:-scrollY,bottom:Infinity}
  let shaped = false
  for (let node=el;node;node=node.parentElement) {
    const {overflowX,overflowY,clip,clipPath,position} = getComputedStyle(node)
    const name = node.localName
    if (clipPath!=='none' || (clip!=='auto' && ['absolute','fixed'].includes(position))) {
      shaped = true
      clips.add(name+' ('+(clipPath!=='none'?'clip-path':'clip')+')')
    }
    // Root and propagated body overflow govern page scrolling. Only a
    // locked viewport cuts off text that continues below the fold.
    const viewport = node===root || (node===document.body && getComputedStyle(root).overflow==='visible')
    if (viewport && !['hidden','clip'].includes(overflowY)) continue
    if (overflowX==='visible' && overflowY==='visible') continue
    const rect = node.getBoundingClientRect()
    const sx = rect.width/node.offsetWidth || 1, sy = rect.height/node.offsetHeight || 1
    const left = viewport?0:rect.left+node.clientLeft*sx
    const top = viewport?0:rect.top+node.clientTop*sy
    const right = viewport?innerWidth:left+node.clientWidth*sx
    const bottom = viewport?innerHeight:top+node.clientHeight*sy
    if (node!==el) ancestors.push({name,overflowY,top,bottom})
    if (overflowX!=='visible') {
      bounds.left = Math.max(bounds.left,left)
      bounds.right = Math.min(bounds.right,right)
    }
    if (overflowY!=='visible') {
      bounds.top = Math.max(bounds.top,top)
      bounds.bottom = Math.min(bounds.bottom,bottom)
    }
    clips.add(name+' (overflow: '+overflowX+' '+overflowY+')')
  }

  // Let Chromium apply the combined CSS shapes (including non-rectangular
  // paths). Sample only when needed and bring below-fold rows into view.
  const start = scrollY
  function coverage(left,top,width,height) {
    if (!shaped) return 1
    const steps = 20
    let hits = 0
    for (let row=0;row<steps;row++) {
      const y = top+height*(row+.5)/steps+start
      if (y<scrollY || y>=scrollY+innerHeight) scrollTo({top:y-innerHeight/2,behavior:'instant'})
      for (let col=0;col<steps;col++) {
        const x = left+width*(col+.5)/steps
        if (document.elementsFromPoint(x,y-scrollY).some(hit=>el.contains(hit))) hits++
      }
    }
    return hits/(steps*steps)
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
  let visible = 0
  try {
    for (const rect of rendered) {
      const left = Math.max(rect.left,bounds.left), top = Math.max(rect.top,bounds.top)
      const width = Math.min(rect.right,bounds.right)-left
      const height = Math.min(rect.bottom,bounds.bottom)-top
      if (width>0 && height>0) visible += width*height*coverage(left,top,width,height)
    }
  } finally {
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
  return {...edges(el),parent,text:el.innerText,ancestors,scrollY,
    area:area(rendered),visible,clips:[...clips],intrinsicArea,intrinsicWidth:el.offsetWidth,
    documentWidth:root.scrollWidth,scrollWidth:el.scrollWidth,clientWidth:el.clientWidth,
    overflowY:getComputedStyle(el).overflowY,scrollHeight:el.scrollHeight,clientHeight:el.clientHeight}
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

export async function heroes(browser,{base,check,note,monitoredPage}) {
  const widths = [360,768,1000,1024,1280,1440]
  const original = new Map()
  // Isolate all substitutions from the experiment, even on a deployed build.
  const controlled = await browser.newContext({colorScheme:'light'})
  try {
    await controlled.route(optimizer+'*',route=>route.fulfill({contentType:'text/javascript',body:''}))
    const page = await monitoredPage(controlled)
    const headline = page.locator('h1#hero-headline')
    for (const width of widths) {
      await page.setViewportSize({width,height:width===360?800:900})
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
  const published = await browser.newContext({colorScheme:'light'})
  try {
    const page = await monitoredPage(published)
    const id = 'UAT-HERO-02'
    let requested
    page.on('request',request=>{
      if (request.url().split('?')[0]===optimizer) requested = true
    })
    for (const width of widths) {
      await page.setViewportSize({width,height:width===360?800:900})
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
