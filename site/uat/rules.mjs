import { readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import MarkdownIt from 'markdown-it'
import { parseHTML } from 'linkedom'
import { spanishPlayground } from '../../lang/playground/spanish.mjs'
import { spanishDownloads } from '../pages.mjs'
import known from './known-failures.json' with {type:'json'}

// Each listed symptom can account for one failure per width. A second
// occurrence or another message in that journey needs its own review.
export function assess(id,errors,basePath='/') {
  const remaining = (known[id] || []).flatMap(rule=>rule.widths.map(width=>({
    ...rule,page:basePath+rule.page.slice(1),width
  })))
  let policy = errors.length?'known':remaining.length?'unexpected pass':'pass'
  for (const error of errors) {
    const index = remaining.findIndex(r=>r.page===error.page && r.width===error.width &&
      isDeepStrictEqual(r.signature,error.signature ?? error.message))
    if (index===-1) policy = 'blocking'
    else remaining.splice(index,1)
  }
  return {policy,missing:remaining}
}

export function midaUnavailable(url,text,siteOrigin) {
  if (!URL.canParse(url)) return false
  const {origin} = new URL(url)
  if (origin===siteOrigin || !['https://api-us.mida.so','https://cdn.mida.so'].includes(origin)) return false
  return /^Failed to load resource: the server responded with a status of (403|408|429|5\d\d)( \([^)]*\))?$/.test(text) ||
    /^Failed to load resource: net::ERR_(BLOCKED_BY_CLIENT|CONNECTION_(CLOSED|FAILED|REFUSED|RESET|TIMED_OUT)|NAME_NOT_RESOLVED|INTERNET_DISCONNECTED|TIMED_OUT|ADDRESS_UNREACHABLE|FAILED)$/.test(text)
}

export function chapterPaths(base,url,paths) {
  const english = new URL('docs/getting-started.html',base).href
  const spanish = new URL('docs/getting-started-es.html',base).href
  const expected = url===spanish?spanish:english
  const starts = paths.filter(path=>path===english || path===spanish)
  if (starts.length!==1 || starts[0]!==expected)
    throw new Error('Wrong getting started chapter. Expected '+expected+', found '+starts.join(', '))
  return url===spanish?paths.map(path=>path===spanish?english:path):paths
}

// Runs inside the page. Only discard download labels checked separately by the journey.
export function articleContent(el) {
  const copy = el.cloneNode(true)
  const labels = [...copy.querySelectorAll('.download a')].map(a=>a.textContent)
  copy.querySelectorAll('.snippet,.download a').forEach(e=>e.remove())
  return {labels,prose:copy.textContent}
}

// The hand-maintained translation is the reference, including lists and tables.
const spanish = readFileSync(new URL('../../docs/getting-started-es.md',import.meta.url),'utf8')
const {document} = parseHTML('<article>'+new MarkdownIt().render(spanish)+'</article>')
for (const pre of document.querySelectorAll('pre')) pre.remove()
export const normalize = text=>text.replace(/\s+/g,' ').trim()
export const translation = normalize(document.querySelector('article').textContent)
// Include generated instructions even when they never occur in Markdown.
// Keep short UI labels whole. Match longer passages by consecutive words
// so a single translated sentence inside an English summary is enough.
for (const html of [...Object.values(spanishPlayground),...Object.values(spanishDownloads)])
  document.querySelector('article').insertAdjacentHTML('beforeend','<p>'+html+'</p>')
for (const code of document.querySelectorAll('code')) code.replaceWith(' ')
const words = text=>text.normalize('NFC').toLowerCase().match(/\p{L}+/gu) || []
const phrases = new Set()
for (const el of document.querySelectorAll('h1,h2,h3,p,li,th,td')) {
  const tokens = words(el.textContent)
  if (!tokens.length) continue
  const size = Math.min(3,tokens.length)
  for (let i=size;i<=tokens.length;i++) phrases.add(tokens.slice(i-size,i).join(' '))
}

export function spanishInEnglish(text) {
  const tokens = words(text)
  for (let i=0;i<tokens.length;i++) {
    for (let size=3;size>0;size--) {
      const phrase = tokens.slice(i,i+size).join(' ')
      if (phrases.has(phrase)) return phrase
    }
  }
  return text.toLowerCase().match(/[¿¡]|\b(?:hola|gracias|bienvenidos?|puedes|deberías|ejecuta|ejecutar|comprueba|siguiente|código|ejemplo|descargar|programa|español)\b|(?:aplicación|versión preliminar)/u)?.[0]
}

export function guideLessons(names) {
  const errors = []
  if (!names.includes('Try a program')) errors.push('Missing Try a program')
  if (names.includes('Prueba un programa')) errors.push('From the guides includes Prueba un programa')
  return errors
}

// Runs inside the page. Count only the cards and badges a reader can see.
export function releaseContent() {
  const shown = selector=>[...document.querySelectorAll(selector)]
    .filter(el=>el.checkVisibility({opacityProperty:true,visibilityProperty:true}) && el.innerText.trim())
  const id = card=>card.querySelector('h3').innerText.split(' ')[0]
  return {
    preview:document.querySelector('.status-note').innerText,
    band:document.querySelector('.status-band .eyebrow').textContent.trim(),
    summary:document.querySelector('.status-band .measure').innerText,
    cards:shown('.status-card').map(id),
    badges:shown('.status').map(el=>{
      const card = el.closest('.status-card')
      const owner = card?id(card):el.closest('.status-note')?'preview':'feature'
      const state = ['planned','available'].filter(c=>el.classList.contains(c)).join(' ')
      return [owner,el.innerText.trim(),state]
    })
  }
}

export function releaseIssues({version,build,preview,band,summary,headings,cards,badges}) {
  const errors = []
  const fail = (message,signature)=>errors.push({message,signature})
  if (!version || !build.startsWith('Cork '+version+' ·') ||
      !preview.startsWith('Developer preview '+version+' ·'))
    fail(`Download ${version}, ${build}, status line “${preview}”`)

  if (band!=='Developer preview '+version) fail('Wrong status section version “'+band+'”')
  const states = new Map()
  for (const heading of headings) {
    const match = /^(M\d+)\b.*— (Available today|Planned)$/i.exec(heading)
    if (!match || states.has(match[1])) fail('Unrecognised or duplicate milestone '+heading)
    else states.set(match[1],match[2].toLowerCase())
  }
  if (!states.size) fail('Missing roadmap milestones')
  for (const id of states.keys()) {
    if (cards.filter(card=>card===id).length!==1) fail('Expected one card for '+id)
  }
  // An unreadable summary fails, so rewording it cannot skip the comparison.
  const range = /\bM(\d+)(?:\s*[–—-]\s*|\s+(?:through|to)\s+)M(\d+)\s+are\s+available\b/i.exec(summary)
  if (!range) fail('No available milestone range in “'+summary+'”')
  else {
    const available = [...states].filter(([,state])=>state==='available today').map(([id])=>id)
    if (available.length!==Number(range[2])-Number(range[1])+1 ||
        available.some(id=>Number(id.slice(1))<Number(range[1]) || Number(id.slice(1))>Number(range[2])))
      fail(`${summary} Roadmap availability: ${available.join(', ')}`,
        {summaryRange:['M'+range[1],'M'+range[2]],available})
  }
  const previewBadges = badges.filter(([owner])=>owner==='preview')
  if (/planned/i.test(preview) || previewBadges.length!==1 ||
      previewBadges[0][1].toLowerCase()!=='available today' || previewBadges[0][2]!=='available') {
    const labels = previewBadges.map(([,label,style])=>label+' ('+style+')')
    fail('Expected one available preview badge on “'+preview+'”, found '+(labels.join(', ') || 'none'),
      {previewBadges:previewBadges.map(([,label,style])=>[label,style])})
  }
  for (const id of cards) {
    if (badges.filter(([owner])=>owner===id).length!==1) fail('Expected one badge for '+id)
  }
  for (const [owner,label,style] of badges) {
    if (owner==='preview') continue
    const expected = owner==='feature'?'available today':states.get(owner)
    const state = label.toLowerCase()==='opaque types today'?'available today':label.toLowerCase()
    if (state!==expected || style!==state.split(' ')[0])
      fail(`${owner} says “${label}” (${style}), expected ${expected || 'a roadmap entry'}`)
  }
  return errors
}

export function overflow(width,scrollWidth) {
  if (scrollWidth>width) return `scrollWidth ${scrollWidth}px exceeds viewport ${width}px`
}

export function headlineIssue(box,{width},text) {
  const issues = []
  if (box.documentWidth>width) issues.push('document overflow')
  const rendered = box.right-box.left
  const intrinsic = box.intrinsicWidth ?? box.clientWidth
  if (box.clientWidth<=1 || rendered<=1 || rendered<intrinsic*.1)
    issues.push(`collapsed h1 width (${rendered.toFixed(2)}px rendered, ${intrinsic}px intrinsic)`)
  if (box.bottom-box.top<=1) issues.push('collapsed h1 height')
  if (box.scrollWidth>box.clientWidth) issues.push('h1 overflow')
  if (box.left<0) issues.push('outside viewport left')
  if (box.right>width) issues.push('outside viewport right')
  if (box.top+(box.scrollY ?? 0)<0) issues.push('above document top')
  for (const edge of ['left','top']) if (box[edge]<box.parent[edge]) issues.push('outside container '+edge)
  for (const edge of ['right','bottom']) if (box[edge]>box.parent[edge]) issues.push('outside container '+edge)
  if (box.hidden) issues.push('hidden by '+box.hidden)
  if (box.miss) {
    const {line,x,y,hit} = box.miss
    issues.push(`hit test missed line ${line} at (${Math.round(x)}, ${Math.round(y)}), found ${hit}`)
  }
  // A squashed transform can still hit every point in its tiny rectangle.
  if (box.area===0) issues.push('no rendered text')
  else if (box.area<box.intrinsicArea*.95)
    issues.push(`${Math.round(100*box.area/box.intrinsicArea)}% of intrinsic text area visible`)
  if (issues.length) return {
    signature:{headline:text,overflow:issues},
    message:`“${text}” ${issues.join(', ')} · document scrollWidth ${box.documentWidth}px · h1 scrollWidth ${box.scrollWidth}px, clientWidth ${box.clientWidth}px · top ${box.top}px, bottom ${box.bottom}px`
  }
}
