import assert from 'node:assert/strict'
import { english } from './sweep.mjs'
import { articleContent, guideLessons, normalize, releaseIssues, translation } from './rules.mjs'

export async function journeys(page,{base,check,shot,report}) {
  const $ = selector=>page.locator(selector)
  const mobile = page.viewportSize().width===360
  const go = async (path='')=>{
    const response = await page.goto(new URL(path,base).href,{waitUntil:'domcontentloaded'})
    assert.equal(response.status(),200,path+' HTTP '+response.status())
    await page.evaluate(()=>document.fonts.ready)
    await $('#abhide').waitFor({state:'detached'})
  }
  const catalog = async ()=>{
    if (await $('#browse').isVisible()) await $('#browse').click()
    await $('#catalog').waitFor()
  }
  const test = (id,fn)=>check(id,page,fn)

  await test('UAT-HOME-01',async ()=>{
    await go()
    await $('#hero-headline').waitFor()
    await $('#cta-primary').waitFor()
    await shot('UAT-HOME-01',page,'hero')
    await $('#detect').click()
    await $('#fix').waitFor()
    assert.match(await $('#verdict').textContent(),/preview omits needs Printer/)
    await $('#fix').click()
    await $('#retry').waitFor()
    assert.match(await $('#verdict').textContent(),/Passed.*a preview stays on screen/)
  })

  await test('UAT-SEARCH-01',async ()=>{
    await go()
    await $('.search-trigger').click()
    await $('#query').fill('round money')
    const result = $('#matches a').first()
    await result.waitFor()
    assert.match(await result.textContent(),/Number\.to_cents/)
    assert.match(await result.getAttribute('href'),/library\/Number\.html#numberto_cents$/)
    await shot('UAT-SEARCH-01',page,'results')
    await page.keyboard.press('Escape')
    const finder = $('#finder')
    if (await finder.isVisible()) {
      assert.equal(await $('#query').inputValue(),'','Esc neither closed search nor cleared the query')
      await page.keyboard.press('Escape')
    }
    await finder.waitFor({state:'hidden'})
    assert.equal(await finder.evaluate(dialog=>dialog.open),false,'Search dialog is still open')
  })

  await test('UAT-COPY-01',async ()=>{
    const copy = async (button,text)=>{
      assert.ok(text.trim())
      await $(button).first().click()
      await page.waitForFunction(async expected=>await navigator.clipboard.readText()===expected,text)
    }
    await go()
    await copy('.live .copy',await $('.live code').textContent())
    await go('docs/prompts.html')
    await copy('.prompt-copy',await $('#prompt-first').inputValue())
    await go('playground.html')
    await copy('#copyCode',await $('#code').inputValue())
  })

  const choice = name=>$('#choices button[data-name="'+name+'"]')
  const selectedLesson = async name=>{
    assert.equal(await $('#title').textContent(),name)
    await english(page)
  }
  const source = ()=>$('#code').inputValue()
  await test('UAT-PLAY-01',async ()=>{
    await go('playground.html')
    await catalog()
    await choice('First program').click()
    await selectedLesson('First program')
    assert.match(await source(),/double\(21\)/)
    await $('#checkCode').click()
    await $('#results .pass').filter({hasText:'Type-check passed'}).waitFor()
    await $('#run').click()
    await $('#results pre').filter({hasText:/^42$/}).waitFor()
  })

  await test('UAT-PLAY-02',async ()=>{
    await go('playground.html')
    const original = await source()
    await $('#code').fill('main:()->Int\nmain()=42')
    await $('#format').click()
    await $('#results .pass').filter({hasText:/^Formatted$/}).waitFor()
    assert.match(await source(),/main\(\) = 42/)
    await $('#resetCode').click()
    assert.equal(await source(),original)
    assert.ok(await $('#resetCode').isDisabled())
    assert.ok(await $('#edited').isHidden())
  })

  async function guideList() {
    await catalog()
    const group = $('#choices .group').filter({hasText:/^From the guides$/})
    await group.scrollIntoViewIfNeeded()
    return group.evaluate(heading=>{
      const names = []
      for (let el=heading.nextElementSibling; el?.matches('button'); el=el.nextElementSibling)
        names.push(el.innerText.trim())
      return names
    })
  }
  await test('UAT-PLAY-03',async ()=>{
    await go('playground.html')
    const original = await source()
    assert.equal(await $('#next small').textContent(),'Try next')
    const chips = $('#next button')
    assert.ok(await chips.count()>1)
    const name = await chips.first().textContent()
    await chips.first().click()
    await selectedLesson(name)
    const changed = await source()
    assert.notEqual(changed,original)
    assert.ok((await guideList()).includes('Try a program'))
    await choice('Try a program').click()
    await selectedLesson('Try a program')
    assert.notEqual(await source(),changed)
    assert.equal(await $('#category').textContent(),'From the guides')
    await $('#run').click()
    await $('#results .pass').first().waitFor()
    assert.match(await $('#results').innerText(),/^42\s+Passed/)
  })

  await test('UAT-LANG-02',async ()=>{
    await go('playground.html')
    const names = await guideList()
    if (names.includes('Prueba un programa')) await choice('Prueba un programa').scrollIntoViewIfNeeded()
    return guideLessons(names)
  })

  if (mobile) await test('UAT-MOBILE-01',async ()=>{
    await go('playground.html')
    for (const close of ['shade','Escape','button','selection']) {
      await catalog()
      await $('#shade').waitFor()
      assert.equal(await $('#browse').getAttribute('aria-expanded'),'true')
      if (close==='shade') {
        await shot('UAT-MOBILE-01',page,'open')
        await $('#shade').click({position:{x:355,y:180}})
      } else if (close==='Escape') await page.keyboard.press('Escape')
      else if (close==='button') await $('#hide').click()
      else await choice('First program').click()
      await $('#catalog').waitFor({state:'hidden'})
      await $('#shade').waitFor({state:'hidden'})
      assert.equal(await $('#browse').getAttribute('aria-expanded'),'false')
      assert.equal(await $('header[inert],main[inert]').count(),0)
      await $('#code').click()
      assert.ok(await $('#code').evaluate(e=>document.activeElement===e))
    }
  })

  await test('UAT-LANG-03',async ()=>{
    await go('docs/getting-started.html')
    await $('main a[hreflang=es]').click()
    await page.waitForURL('**/docs/getting-started-es.html',{waitUntil:'domcontentloaded'})
    const article = $('main div[lang=es]')
    await article.waitFor()
    const {labels,prose} = await article.evaluate(articleContent)
    assert.ok(labels.some(label=>label.startsWith('Descargar Cork ')))
    for (const label of labels) assert.match(label,/^(Descargar Cork \d+\.\d+\.\d+[\w.-]*|Descargar ZIP del código fuente|Otras descargas|SHA-256)$/)
    const english = prose.match(/\b(the|your|this|will|from|after|and|you|which|with|should|into|download|use|open|first|try|next)\b/i)
    if (english) throw new Error('English in Spanish article near “'+english[0]+'”')
    const text = normalize(prose.replace('Descomprime el archivo y abre la carpeta cork.',''))
    if (text!==translation) {
      let i = 0
      while (text[i]===translation[i]) i++
      throw new Error('Spanish guide differs near “'+text.slice(Math.max(0,i-15),i+70)+'”')
    }
  })

  await test('UAT-DOWNLOAD-01',async ()=>{
    await go()
    if (mobile) await $('.toggle').click()
    await $('#navigation a[href$="downloads.html"]').click()
    await page.waitForURL('**/downloads.html',{waitUntil:'domcontentloaded'})
    const link = $('.artifacts a[download][href$=".tgz"]')
    const name = await $('.artifacts li:has(a[href$=".tgz"]) code').textContent()
    const [download] = await Promise.all([page.waitForEvent('download'),link.click()])
    assert.equal(download.suggestedFilename(),name)
    assert.match(name,/^cstmr-ai-cork-.+\.tgz$/)
    const stream = await download.createReadStream()
    let bytes = 0
    for await (const chunk of stream) bytes+=chunk.length
    assert.ok(bytes>0,'Empty download')
  })

  await test('UAT-STATUS-01',async ()=>{
    await go('downloads.html')
    const file = await $('.artifacts a[download][href$=".tgz"]').getAttribute('href')
    const version = /cstmr-ai-cork-(.+)\.tgz$/.exec(file)?.[1]
    await go('docs/roadmap.html')
    const build = await $('main .crumb').filter({hasText:'commit'}).innerText()
    report.build = build
    const headings = await $('main :is(h2,h3)').filter({hasText:/^M\d+\b/}).allTextContents()
    await go()
    const data = await page.evaluate(()=>{
      const id = card=>card.querySelector('h3').textContent.split(' ')[0]
      return {
        preview:document.querySelector('.status-note').innerText,
        band:document.querySelector('.status-band .eyebrow').textContent.trim(),
        summary:document.querySelector('.status-band .measure').innerText,
        cards:[...document.querySelectorAll('.status-card')].map(id),
        badges:[...document.querySelectorAll('.status')].map(el=>{
          const card = el.closest('.status-card')
          const owner = card?id(card):el.closest('.status-note')?'preview':'feature'
          const state = ['planned','available'].filter(c=>el.classList.contains(c)).join(' ')
          return [owner,el.innerText.trim(),state]
        })
      }
    })
    await $('.status-note').scrollIntoViewIfNeeded()
    await shot('UAT-STATUS-01',page,'preview')
    await $('.status-band').scrollIntoViewIfNeeded()
    return releaseIssues({version,build,headings,...data})
  })
}
