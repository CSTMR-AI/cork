import { readFileSync } from 'node:fs'
import MarkdownIt from 'markdown-it'
import { parseHTML } from 'linkedom'
import known from './known-failures.json' with {type:'json'}

export function classify(id,errors) {
  if (!errors.length) return known[id]?'unexpected pass':'pass'
  return errors.every(error=>error===known[id])?'known':'blocking'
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
  if (!version || !build.startsWith('Cork '+version+' ·') ||
      !preview.startsWith('Developer preview '+version+' ·') || /planned/i.test(preview))
    errors.push(`Download ${version}, ${build}, status line “${preview}”`)

  if (band!=='Developer preview '+version) errors.push('Wrong status section version “'+band+'”')
  const states = new Map()
  for (const heading of headings) {
    const match = /^(M\d+)\b.*— (Available today|Planned)$/i.exec(heading)
    if (!match || states.has(match[1])) errors.push('Unrecognised or duplicate milestone '+heading)
    else states.set(match[1],match[2].toLowerCase())
  }
  if (!states.size) errors.push('Missing roadmap milestones')
  for (const id of states.keys()) {
    if (cards.filter(card=>card===id).length!==1) errors.push('Expected one card for '+id)
  }
  const range = /M(\d+) through M(\d+) are available/i.exec(summary)
  if (range) {
    const available = [...states].filter(([,state])=>state==='available today').map(([id])=>id)
    if (available.length!==Number(range[2])-Number(range[1])+1 ||
        available.some(id=>Number(id.slice(1))<Number(range[1]) || Number(id.slice(1))>Number(range[2])))
      errors.push(`${summary} Roadmap availability: ${available.join(', ')}`)
  }
  for (const id of ['preview',...cards]) {
    if (badges.filter(([owner])=>owner===id).length!==1) errors.push('Expected one badge for '+id)
  }
  for (const [owner,label,style] of badges) {
    const expected = ['preview','feature'].includes(owner)?'available today':states.get(owner)
    const state = label.toLowerCase()==='opaque types today'?'available today':label.toLowerCase()
    if (state!==expected || style!==state.split(' ')[0])
      errors.push(`${owner} says “${label}” (${style}), expected ${expected || 'a roadmap entry'}`)
  }
  return errors
}

export function overflow(width,scrollWidth) {
  if (scrollWidth>width) return `scrollWidth ${scrollWidth}px exceeds viewport ${width}px`
}

export function headlineFits(box,{width,height}) {
  return box.clientWidth>0 && box.scrollWidth<=box.clientWidth &&
    box.left>=0 && box.right<=width && box.top>=0 && box.bottom<=height
}
