import { findEntries } from '../lang/checker/keywords.mjs'

const $ = (selector,root=document)=>root.querySelector(selector)
const $$ = (selector,root=document)=>[...root.querySelectorAll(selector)]
const html = document.documentElement
const {rows,library} = globalThis.CORK_INDEX
const toast = $('.toast')
let toastTimer
function notify(message) {
  clearTimeout(toastTimer)
  toast.hidden = false
  toast.textContent = message
  toastTimer = setTimeout(()=>toast.hidden=true,2700)
}

const theme = $('.theme')
function dark() { return html.dataset.theme==='dark' }
theme.setAttribute('aria-pressed',String(dark()))
theme.onclick = ()=>{
  html.dataset.theme = dark()?'light':'dark'
  theme.setAttribute('aria-pressed',String(dark()))
  try { localStorage.setItem('cork-theme',html.dataset.theme) } catch {}
}
const toggle = $('.toggle')
const mast = $('.mast')
function openMenu(open) {
  mast.classList.toggle('open',open)
  toggle.setAttribute('aria-expanded',String(open))
}
toggle.onclick = ()=>openMenu(!mast.classList.contains('open'))
document.addEventListener('click',event=>{ if (!mast.contains(event.target)) openMenu(false) })
document.addEventListener('focusin',event=>{ if (!mast.contains(event.target)) openMenu(false) })
document.addEventListener('keydown',event=>{
  if (event.key==='Escape' && mast.classList.contains('open')) {
    openMenu(false)
    toggle.focus()
  }
})
const side = $('.side')
if (side) {
  const here = $('[aria-current]',side)
  if (here && here.getBoundingClientRect().bottom>innerHeight-30)
    side.scrollTop += here.getBoundingClientRect().top-innerHeight/2
}
const sections = $$('.toc a').map(a=>[a,document.getElementById(a.hash.slice(1))])
if (sections.length) {
  let last
  function highlight() {
    let item
    for (const [link,heading] of sections) {
      if (!heading || heading.getBoundingClientRect().top>135) break
      item = link
    }
    if (last===item) return
    last?.removeAttribute('aria-current')
    last = item
    if (item) {
      item.setAttribute('aria-current','location')
      const parent = $('.toc')
      const rect = item.getBoundingClientRect(), bounds = parent.getBoundingClientRect()
      if (rect.top<bounds.top || rect.bottom>bounds.bottom) parent.scrollTop += rect.top-bounds.top-parent.clientHeight/2
    }
  }
  addEventListener('scroll',highlight,{passive:true})
  highlight()
}

// Search the generated headings and signatures locally. Reuse the CLI's
// vocabulary for intent queries such as "round money".
const modal = $('#finder'), field = $('#query'), matches = $('#matches')
const openSearch = $('.search-trigger')
if (/Mac|iPhone|iPad/.test(navigator.platform)) $('kbd',openSearch).textContent = '⌘ K'
let selected = 0
function results(value) {
  const term = value.trim().toLowerCase()
  if (!term) return ['Get started','Agent prompts','Effects and failures','Adopt one rule','CLI commands','Standard library','Troubleshooting']
    .map(t=>rows.find(([title,,path])=>title===t && !path.includes('#'))).filter(Boolean)
  const terms = term.split(/\s+/)
  const suggestions = new Map(findEntries(library,term).slice(0,15).map(({name},i)=>[name,110-i]))
  const ranked = []
  for (const row of rows) {
    const [name,group,path,description] = row
    const title = name.toLowerCase()
    const text = [title,group,description].join(' ').toLowerCase()
    const full = terms.every(word=>text.includes(word))
    let score = group==='Library'?suggestions.get(name) || 0:0
    if (full) score += title===term?500:title.startsWith(term)?250:title.includes(term)?145:text.includes(term)?55:20
    if (score>0) ranked.push({row,score:score+(path.includes('#')?0:6)+(group==='CLI'?8:0)})
  }
  return ranked.sort((a,b)=>b.score-a.score).slice(0,40).map(r=>r.row)
}
function choose(index,scroll=false) {
  const list = [...matches.children]
  if (!list.length) return
  list[selected]?.setAttribute('aria-selected','false')
  selected = (index+list.length)%list.length
  const row = list[selected]
  row.setAttribute('aria-selected','true')
  field.setAttribute('aria-activedescendant',row.id)
  if (scroll) row.scrollIntoView({block:'nearest'})
}
function renderMatches() {
  selected = 0
  matches.replaceChildren()
  matches.scrollTop = 0
  field.removeAttribute('aria-activedescendant')
  const list = results(field.value)
  $('#match-count').textContent = !field.value.trim()?'Popular pages':list.length?
    (list.length===40?'Top 40':list.length)+' result'+(list.length===1?'':'s'):'No results. Try a shorter name, an error or a command.'
  for (const [index,[title,category,path]] of list.entries()) {
    const a = document.createElement('a')
    a.href = html.dataset.root+path
    a.role = 'option'
    a.tabIndex = -1
    a.setAttribute('aria-selected','false')
    a.id = 'match-'+index
    for (const [tag,text] of [['span',title],['small',category]]) {
      const node = document.createElement(tag)
      node.textContent = text
      a.append(node)
    }
    a.onpointermove = ()=>choose(index)
    a.onclick = ()=>modal.close()
    matches.append(a)
  }
  choose(0)
}
function search() {
  openMenu(false)
  field.value = ''
  renderMatches()
  modal.showModal()
  field.focus()
}
openSearch.onclick = search
field.oninput = renderMatches
field.onkeydown = event=>{
  if (['ArrowDown','ArrowUp','Enter'].includes(event.key)) {
    event.preventDefault()
    if (event.key==='Enter') matches.children[selected]?.click()
    else choose(selected+(event.key==='ArrowDown'?1:-1),true)
  }
}
$('.dismiss').onclick = ()=>modal.close()
modal.addEventListener('click',event=>{
  const b = modal.getBoundingClientRect()
  if (event.clientX<b.left || event.clientX>b.right || event.clientY<b.top || event.clientY>b.bottom) modal.close()
})
document.addEventListener('keydown',event=>{
  if (event.target.closest('input,textarea,[contenteditable]') || modal.open) return
  if ((event.key.toLowerCase()==='k' && (event.ctrlKey || event.metaKey)) || (event.key==='/' && !event.ctrlKey && !event.metaKey && !event.altKey)) {
    event.preventDefault()
    search()
  }
})

async function copy(text,button) {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    const tmp = document.createElement('textarea')
    tmp.className = 'clipboard'
    tmp.value = text
    document.body.append(tmp)
    try {
      tmp.select()
      if (!document.execCommand('copy')) throw new Error()
    } catch { notify('Copy unavailable. Select the text to copy it.'); return }
    finally { tmp.remove(); button.focus() }
  }
  notify(button.id==='share'?'Example link copied':button.classList.contains('prompt-copy')?'Prompt copied':'Code copied')
  button.classList.add('copied')
  setTimeout(()=>button.classList.remove('copied'),1600)
}
const boxFor = button=>button.closest('.snippet')
const codeFor = button=>$('pre code',boxFor(button)).textContent
for (const button of $$('.copy')) button.onclick = ()=>copy(codeFor(button),button)

for (const group of $$('.prompt-box')) {
  const text = $('textarea',group)
  const reset = $('.prompt-reset',group)
  const button = $('.prompt-copy',group)
  function changed() {
    reset.hidden = text.value===text.defaultValue
    button.disabled = !text.value.trim()
    button.classList.remove('copied')
  }
  text.oninput = changed
  button.onclick = ()=>copy(text.value,button)
  reset.onclick = ()=>{
    text.value = text.defaultValue
    changed()
    text.focus()
  }
  changed()
}

function run(source) {
  return new Promise(resolve=>{
    let worker, timer, url
    function finish(reply) {
      clearTimeout(timer)
      worker?.terminate()
      if (url) URL.revokeObjectURL(url)
      resolve(reply)
    }
    const unavailable = ()=>finish({ok:false,error:'The browser could not start the checker. Try the local CLI.'})
    try {
      if (!globalThis.CORK_WORKER) return unavailable()
      url = URL.createObjectURL(new Blob([globalThis.CORK_WORKER],{type:'text/javascript'}))
      worker = new Worker(url,{type:'module'})
      timer = setTimeout(()=>finish({ok:false,error:'Stopped after five seconds. Try the CLI for a longer run.'}),5000)
      worker.onmessage = event=>finish(event.data)
      worker.onerror = unavailable
      worker.postMessage({action:'run',source})
    } catch { unavailable() }
  })
}
function output(result,reply) {
  const lines = []
  if (reply.error) lines.push((reply.line?'Line '+reply.line+' · ':'')+reply.error)
  if (reply.console?.length) lines.push(...reply.console)
  if (reply.value!==undefined) lines.push(reply.value)
  for (const check of reply.checks || []) {
    const count = check.status==='Sampled' || check.status==='Exhaustive'?' ('+check.accepted+' cases)':''
    lines.push(check.status+count+' · '+check.name)
  }
  if (reply.note) lines.push(reply.note)
  result.dataset.status = reply.ok?'pass':'fail'
  result.textContent = lines.join('\n') || 'Check passed.'
  result.hidden = false
}
async function perform(button,result) {
  result.textContent = 'Checking…'
  result.hidden = false
  delete result.dataset.status
  button.disabled = true
  const reply = await run(codeFor(button))
  output(result,reply)
  button.disabled = false
  return reply
}
for (const button of $$('.run')) button.onclick = ()=>perform(button,$('.results',boxFor(button)))

function enablePreview() {
  const box = $('.live'), source = $('pre code',box)
  const check = $('#detect'), fix = $('#fix'), retry = $('#retry')
  const verdict = $('#verdict'), explain = $('#explanation')
  const initial = explain.innerHTML, hint = verdict.textContent
  function setSource(id) { source.replaceChildren($(id).content.cloneNode(true)) }
  function step(next) {
    for (const button of [check,fix,retry]) button.hidden = next!==button
    next.focus({preventScroll:true})
    box.classList.toggle('caught',next===fix)
  }
  check.onclick = async ()=>{
    // Run the displayed code in the same one-use worker as the guide examples.
    verdict.textContent = 'Checking…'
    check.disabled = true
    const reply = await run(source.textContent)
    output(verdict,reply)
    check.disabled = false
    if (reply.error?.includes('preview omits needs Printer')) {
      explain.innerHTML = '<p>Adding <code>needs Printer</code> would allow printing. Keep the promise instead. Remove the stray call and run the test.</p>'
      step(fix)
    }
  }
  fix.onclick = async ()=>{
    setSource('#repaired')
    fix.disabled = true
    const reply = await run(source.textContent)
    output(verdict,reply)
    fix.disabled = false
    if (reply.ok) explain.innerHTML = '<p><strong>Paper saved.</strong> The test checks the greeting. The signature rules out printer access. <a href="docs/effects.html">See how effects work</a>.</p>'
    step(retry)
  }
  retry.onclick = ()=>{
    setSource('#initial')
    explain.innerHTML = initial
    delete verdict.dataset.status
    verdict.textContent = hint
    step(check)
  }
  const share = $('#share')
  if (location.protocol==='file:') share.hidden = true
  else share.onclick = ()=>copy(new URL('#preview',location.href).href,share)
}
if ($('.live')) enablePreview()

const tabs = $$('[role=tab]')
for (const tab of tabs) {
  tab.onclick = ()=>{
    for (const candidate of tabs) {
      const active = candidate===tab
      candidate.tabIndex = active?0:-1
      candidate.setAttribute('aria-selected',String(active))
      document.getElementById(candidate.getAttribute('aria-controls')).hidden = !active
    }
  }
  tab.onkeydown = event=>{
    if (['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) {
      event.preventDefault()
      const other = event.key==='Home'?tabs[0]:event.key==='End'?tabs.at(-1):tabs.find(t=>t!==tab)
      other.focus()
      other.click()
    }
  }
}
