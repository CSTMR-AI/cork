import { decodeHTML } from 'entities'
import { readdirSync,readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { unescape as unescapePercent } from 'node:querystring'
import { decisions,decode,recordPath } from './records.mjs'

// Decode text, never links. Repeat for nested encodings, failing closed if
// the input doesn't settle. Preserve case until after entity and data decoding.
function normalize(source) {
  for (let pass=0;pass<16;pass++) {
    const text=decodeHTML(unescapePercent(source.normalize('NFKC')))
      .replace(/\\(?:u\{([a-f\d]{1,6})\}|u([a-f\d]{4})|x([a-f\d]{2}))/gi,
        (_,point,unit,byte)=>String.fromCodePoint(parseInt(point??unit??byte,16)))
      .replace(/\\([./%&#_-])/g,'$1')
      .replace(/\s/g,' ').replace(/[\p{C}\p{Default_Ignorable_Code_Point}]/gu,'')
    if (text===source) return text.replace(/[\\∕⁄]/g,'/')
    source=text
  }
  throw Error('Too many nested encodings in lang/DECISIONS.md')
}

function checkReferences(source,section,approvals,aliases,depth=0) {
  if (depth>8) throw Error('Too many nested data URIs in lang/DECISIONS.md')
  const normalized=normalize(source)
  for (const [,data] of normalized.matchAll(/data:[^\s,]*;base64,([a-z0-9+/_=-]+)/gi))
    checkReferences(Buffer.from(data,'base64').toString(),section,approvals,aliases,depth+1)

  const text=normalized.toLowerCase()
  function check(file) {
    const decision=approvals.get(file)
    if (!decision) throw Error('Missing or linked compatibility record '+decisions+file)
    if (decision.section!==section)
      throw Error(file+' belongs in lang/DECISIONS.md §'+decision.section)
  }
  // Check basenames even outside a path, including examples and unused definitions.
  const compact=text.replaceAll(' ','')
  for (const file of approvals.keys()) if (compact.includes(file)) check(file)
  for (const alias of aliases) if (text.includes(alias)) throw Error('Linked ledger input '+alias)

  // Check paths independently of known basenames so a missing file cannot
  // hide beside a valid one. Keep the ledger's own filename and prose ordinary.
  const paths=text.replace(/d *e *c *i *s *i *o *n *s/g,'decisions')
  for (const [,file] of paths.matchAll(/decisions *\/([^ <>"'`?#)\]]*)/g)) check(file)
  const directory=/stability\/decisions|[/("'`=<:,] *decisions\b(?!\.md\b)|\bdecisions (directory|folder)\b/
  if (directory.test(paths) &&
      ![...approvals.values()].some(decision=>decision.section===section))
    throw Error('Unexpected decisions directory reference in lang/DECISIONS.md')
}

export function ledgerSections(root,approvals) {
  const ledger=recordPath(root,'lang/DECISIONS.md')
  const source=decode(readFileSync(ledger))
  // Reject local symlink aliases without resolving or following ledger URLs.
  const aliases=readdirSync(dirname(ledger),{withFileTypes:true})
    .filter(entry=>entry.isSymbolicLink()).map(entry=>normalize(entry.name).toLowerCase())
  const sections=new Set()
  let section
  let lines=[]
  for (const line of source.split(/\r\n?|\n/)) {
    const heading=/^## ([1-9][0-9]*)\. \S/.exec(line)
    if (heading) {
      checkReferences(lines.join('\n'),section,approvals,aliases)
      lines=[]
      section=Number(heading[1])
      if (!Number.isSafeInteger(section)) throw Error('Invalid decision section '+heading[1])
      if (sections.has(section)) throw Error('Duplicate decision §'+section)
      sections.add(section)
    } else if (/^[\s>]*##(?!#)|^[\s>]*#+\s*\d+[.)]/.test(line) ||
        /^---+\s*$/.test(line) && /^\d+\. /.test(lines.at(-1))) {
      throw Error('Expected canonical ledger heading in lang/DECISIONS.md. Use ## N. Title')
    }
    lines.push(line)
  }
  checkReferences(lines.join('\n'),section,approvals,aliases)
  return sections
}
