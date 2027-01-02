import { isDeepStrictEqual } from 'node:util'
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

export const normalize = text=>text.replace(/\s+/g,' ').trim()

// Runs inside the page. Count only the cards and badges a reader can see.
export function releaseContent() {
  const shown = selector=>[...document.querySelectorAll(selector)]
    .filter(el=>el.checkVisibility({opacityProperty:true,visibilityProperty:true}) && el.innerText.trim())
  const id = card=>card.querySelector('h3').innerText.split(' ')[0]
  const name = heading=>[...heading.childNodes].filter(n=>!n.matches?.('.status')).map(n=>n.textContent).join('').trim()
  return {
    preview:document.querySelector('.status-note').innerText,
    band:document.querySelector('.status-band .eyebrow').textContent.trim(),
    summary:document.querySelector('.status-band .measure').innerText,
    home:document.body.innerText,
    cards:shown('.status-card').map(id),
    features:shown('.explain h3').map(name),
    badges:shown('.status').map(el=>{
      const card = el.closest('.status-card')
      const heading = el.closest('h3')
      const owner = card?id(card):el.closest('.status-note')?'preview':heading?name(heading):'page'
      const state = ['planned','available'].filter(c=>el.classList.contains(c)).join(' ')
      return [owner,el.innerText.trim(),state]
    })
  }
}

// Every milestone range in the text, and any milestone called available or planned.
// Planned work is read too, so a stale sentence cannot name finished milestones.
export function milestoneClaims(text) {
  const claims = []
  const id = '(?:M|milestones? )\\d{1,2}\\b', dash = ' ?[‐‑–—−-] ?| (?:through|to) '
  const list = new RegExp(`\\b${id}(?:(?:${dash})M?\\d{1,2}\\b|(?:, and |, | and | & )${id})*`,'gi')
  for (const sentence of text.split(/\n|[.;!?](?=\s|$)/)) {
    const line = normalize(sentence)
    const found = [...line.matchAll(list)]
    const end = i=>found[i].index+found[i][0].length
    // A status may label the list that follows it, as in “Planned: M6”. After an
    // earlier list it must stand apart from that list's own verb.
    const labels = found.map((match,i)=>{
      const start = i?end(i-1):0
      const before = line.slice(start,match.index)
      const label = /\b(?:(not (?:yet )?|no longer )?available|planned)(?: today| now)?(?: milestones?)?(?: ?:| [—–-]| (?:are|is|includes?)) ?$/i.exec(before)
      if (label && (!i || /(?:^|[,(—–-]|\band) ?$/.test(before.slice(0,label.index))))
        return {at:start+label.index,planned:Boolean(label[1]) || /^planned/i.test(label[0])}
    })
    for (const [i,match] of found.entries()) {
      const after = line.slice(end(i),labels[i+1]?.at ?? found[i+1]?.index)
      const before = i===0?line.slice(0,match.index):''
      const ids = new Set(), ranges = []
      for (const part of match[0].split(/, and |, | and | & /i)) {
        const ends = part.match(/\d+/g).map(Number)
        const [low,high] = [Math.min(...ends),Math.max(...ends)]
        for (let n=low;n<=high;n++) ids.add('M'+n)
        if (new RegExp(dash,'i').test(part)) ranges.push([low,high])
      }
      const range = ranges.length>0
      const label = labels[i]
      const available = label?!label.planned:
        /\bavailable\b/i.test(after) || (ids.size>1 && /\bavailable\b/i.test(before))
      const planned = label?.planned || /^[\s(:–—-]*(?:(?:is|are|still|now|all) )*planned\b/i.test(after) ||
        ((range || available) && /\b(?:not|will|no longer)\b|n[’']t\b/i.test(after.split(/\bavailable\b/i)[0]))
      // Only a plain statement can serve as the summary. “Partly available” cannot.
      const plain = /^ (?:(?:is|are|all|now) )+available\b/i.test(after)
      if (range || available || planned) claims.push({text:line,ids:[...ids],range,ranges,plain,planned})
    }
  }
  return claims
}

// The one feature that is only partly protected carries a narrower label.
const featureLabels = {'Protected decisions':'opaque types today'}

export function releaseIssues({version,build,preview,band,summary,home=summary,headings,cards,features=[],badges}) {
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
  // A statement with ranges must name the full available set, and each range
  // must be a complete run of it. One milestone or a list only has to be true.
  // Planned work must be on the roadmap as planned.
  const available = [...states].filter(([,state])=>state==='available today').map(([id])=>id)
  const full = ids=>isDeepStrictEqual(new Set(ids),new Set(available))
  const complete = ([low,high])=>![low-1,high+1].some(n=>available.includes('M'+n))
  const agrees = ({ids,range,ranges,planned})=>planned?ids.every(id=>states.get(id)==='planned'):
    range?full(ids) && ranges.every(complete):ids.every(id=>available.includes(id))
  const stated = milestoneClaims(summary)
  // The summary needs one plain statement of exactly the available set, so
  // rewording it cannot skip the comparison. A wrong claim there is reported below.
  if (stated.every(agrees) && !stated.some(({plain,ids})=>plain && full(ids)))
    fail('No available milestone range in “'+summary+'”')
  const claims = new Map([...stated,...milestoneClaims(home)].map(claim=>[JSON.stringify(claim),claim]))
  for (const claim of claims.values())
    if (!agrees(claim)) fail(`“${claim.text}” Roadmap availability: ${available.join(', ')}`)
  const previewBadges = badges.filter(([owner])=>owner==='preview')
  if (/planned/i.test(preview) || previewBadges.length!==1 ||
      previewBadges[0][1].toLowerCase()!=='available today' || previewBadges[0][2]!=='available') {
    const labels = previewBadges.map(([,label,style])=>label+' ('+style+')')
    fail('Expected one available preview badge on “'+preview+'”, found '+(labels.join(', ') || 'none'),
      {previewBadges:previewBadges.map(([,label,style])=>[label,style])})
  }
  for (const id of [...cards,...features]) {
    if (badges.filter(([owner])=>owner===id).length!==1) fail('Expected one badge for '+id)
  }
  for (const [owner,label,style] of badges) {
    if (owner==='preview') continue
    const expected = cards.includes(owner)?states.get(owner):featureLabels[owner] || 'available today'
    const shown = normalize(label).toLowerCase()
    if (shown!==expected || style!==(shown==='planned'?'planned':'available'))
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
  // Tall glyphs exceed a tight line box, which matters only when the h1 clips.
  if (box.overflowY!=='visible' && box.scrollHeight>box.clientHeight)
    issues.push(`h1 clipped vertically (${box.clientHeight}px of ${box.scrollHeight}px)`)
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
