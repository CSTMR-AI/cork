import { readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import MarkdownIt from 'markdown-it'
import { parseHTML } from 'linkedom'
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
const headings = [...document.querySelectorAll('h1,h2,h3')].map(h=>h.textContent.toLowerCase())
// Match runs of prose, without treating shared commands and filenames as Spanish.
for (const code of document.querySelectorAll('code')) code.replaceWith(' ')
function* phrases(text) {
  const words = text.toLowerCase().match(/\p{L}+/gu) || []
  for (let i=2;i<words.length;i++) yield words.slice(i-2,i+1).join(' ')
}
const guidePhrases = new Set()
for (const el of document.querySelectorAll('p,li,th,td'))
  for (const phrase of phrases(el.textContent)) guidePhrases.add(phrase)

export function spanishInEnglish(text) {
  const prose = normalize(text).toLowerCase()
  for (const phrase of phrases(prose)) if (guidePhrases.has(phrase)) return phrase
  return headings.find(h=>prose.includes(h)) ||
    prose.match(/[¿¡]|\b(?:hola|gracias|bienvenidos?|puedes|deberías|ejecuta|ejecutar|comprueba|siguiente|código|ejemplo|descargar|programa|español)\b|(?:aplicación|versión preliminar)/u)?.[0]
}

export function guideLessons(names) {
  const errors = []
  if (!names.includes('Try a program')) errors.push('Missing Try a program')
  if (names.includes('Prueba un programa')) errors.push('From the guides includes Prueba un programa')
  return errors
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
  const range = /M(\d+) through M(\d+) are available/i.exec(summary)
  if (range) {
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
  if (box.clientWidth<=1) issues.push('collapsed h1 width')
  if (box.bottom-box.top<=1) issues.push('collapsed h1 height')
  if (box.scrollWidth>box.clientWidth) issues.push('h1 overflow')
  if (box.left<0) issues.push('outside viewport left')
  if (box.right>width) issues.push('outside viewport right')
  if (box.top+(box.scrollY ?? 0)<0) issues.push('above document top')
  for (const edge of ['left','top']) if (box[edge]<box.parent[edge]) issues.push('outside container '+edge)
  for (const edge of ['right','bottom']) if (box[edge]>box.parent[edge]) issues.push('outside container '+edge)
  const clips = overflowY=>overflowY==='hidden' || overflowY==='clip'
  if (clips(box.overflowY) && box.scrollHeight>box.clientHeight) issues.push('clipped by h1')
  for (const {name,overflowY,top,bottom} of box.ancestors ?? []) {
    if (clips(overflowY) && (box.top<top || box.bottom>bottom))
      issues.push(`clipped by ${name} (overflow-y: ${overflowY}, ${top}–${bottom}px)`)
  }
  if (issues.length) return {
    signature:{headline:text,overflow:issues},
    message:`“${text}” ${issues.join(', ')} · document scrollWidth ${box.documentWidth}px · h1 scrollWidth ${box.scrollWidth}px, clientWidth ${box.clientWidth}px · top ${box.top}px, bottom ${box.bottom}px`
  }
}
