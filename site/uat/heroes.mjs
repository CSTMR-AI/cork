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

async function measure(page,headline,label,record) {
  await headline.waitFor()
  const box = await headline.evaluate(async el=>{
    el.getBoundingClientRect()
    await document.fonts.ready
    const edges = node=>{
      const {left,right,top,bottom} = node.getBoundingClientRect()
      return {left,right,top,bottom}
    }
    const root = document.documentElement
    const ancestors = []
    for (let node=el.parentElement;node;node=node.parentElement) {
      const style = getComputedStyle(node)
      const {top,bottom} = edges(node)
      // Root overflow (or body overflow propagated to the viewport) clips at
      // the viewport. Other elements clip at the inside of their borders.
      const viewport = node===root || (node===document.body && getComputedStyle(root).overflow==='visible')
      ancestors.push({name:node.localName,overflowY:style.overflowY,
        top:viewport?0:top+parseFloat(style.borderTopWidth),
        bottom:viewport?innerHeight:bottom-parseFloat(style.borderBottomWidth)})
    }
    return {...edges(el),parent:edges(el.parentElement),text:el.innerText,ancestors,scrollY,
      documentWidth:root.scrollWidth,scrollWidth:el.scrollWidth,clientWidth:el.clientWidth,
      overflowY:getComputedStyle(el).overflowY,scrollHeight:el.scrollHeight,clientHeight:el.clientHeight}
  })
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
