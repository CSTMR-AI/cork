import { readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import MarkdownIt from 'markdown-it'
import { parseHTML } from 'linkedom'
import known from './known-failures.json' with {type:'json'}

// Compare unordered observations without losing duplicate badges or changing report order.
function canonical(signature) {
  if (signature.overflow) return {...signature,overflow:signature.overflow.toSorted()}
  if (signature.available) return {...signature,available:signature.available.toSorted()}
  if (signature.previewBadges) return {...signature,previewBadges:signature.previewBadges.toSorted()}
  return signature
}

// Each listed symptom can account for one failure per width. A second
// occurrence or another message in that journey needs its own review.
export function assess(id,errors) {
  const remaining = (known[id] || []).flatMap(rule=>rule.widths.map(width=>({
    page:rule.page,width,signature:rule.signature
  })))
  let policy = errors.length?'known':remaining.length?'unexpected pass':'pass'
  for (const {page,width,message,signature} of errors) {
    const symptom = canonical(signature ?? message)
    const index = remaining.findIndex(r=>r.page===page && r.width===width &&
      isDeepStrictEqual(canonical(r.signature),symptom))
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
    /^Failed to load resource: net::ERR_(BLOCKED_BY_CLIENT|CONNECTION_(CLOSED|REFUSED|RESET|TIMED_OUT)|NAME_NOT_RESOLVED|INTERNET_DISCONNECTED|TIMED_OUT|ADDRESS_UNREACHABLE|FAILED)$/.test(text)
}

// The hand-maintained translation is the reference, including lists and tables.
const spanish = readFileSync(new URL('../../docs/getting-started-es.md',import.meta.url),'utf8')
const {document} = parseHTML('<article>'+new MarkdownIt().render(spanish)+'</article>')
for (const pre of document.querySelectorAll('pre')) pre.remove()
export const normalize = text=>text.replace(/\s+/g,' ').trim()
export const translation = normalize(document.querySelector('article').textContent)
const headings = [...document.querySelectorAll('h1,h2,h3')].map(h=>h.textContent.toLowerCase())
export function spanishInEnglish(text) {
  const prose = normalize(text).toLowerCase()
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

export function headlineIssue(box,{width,height},text) {
  const issues = []
  if (box.documentWidth>width) issues.push('document overflow')
  if (!box.clientWidth) issues.push('zero h1 width')
  if (box.scrollWidth>box.clientWidth) issues.push('h1 overflow')
  function checkEdges(name,bounds) {
    for (const edge of ['left','top']) if (box[edge]<bounds[edge]) issues.push(name+' '+edge)
    for (const edge of ['right','bottom']) if (box[edge]>bounds[edge]) issues.push(name+' '+edge)
  }
  checkEdges('outside viewport',{left:0,top:0,right:width,bottom:height})
  checkEdges('outside container',box.parent)
  if (issues.length) return {
    signature:{headline:text,overflow:issues},
    message:`“${text}” ${issues.join(', ')} · document scrollWidth ${box.documentWidth}px · h1 scrollWidth ${box.scrollWidth}px, clientWidth ${box.clientWidth}px`
  }
}
