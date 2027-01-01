import MarkdownIt from 'markdown-it'
import { parseFragment } from 'parse5'
import { lstatSync,readFileSync,realpathSync } from 'node:fs'
import { dirname,posix,resolve,sep } from 'node:path'
import { decisions,decode,recordPath } from './records.mjs'

function invalid() {
  throw Error('Expected canonical ledger heading or link in lang/DECISIONS.md. Use ## N. Title and ../'+decisions+'<name>.json')
}

// Resolve from the ledger, never from the process cwd. Keep the written form
// separate from the decoded destination: neither Markdown escapes nor URL
// normalisation may manufacture a canonical spelling.
function resolver(root,ledger,approvals) {
  const base=realpathSync(root)
  const directory=resolve(base,decisions)
  const files=new Map()
  for (const file of approvals.keys()) files.set(realpathSync(recordPath(root,decisions+file)),file)
  return function decision(href,written=href) {
    const path=href.split(/[?#]/,1)[0]
    if (!path) return
    let local=path
    if (/^https?:\/\//i.test(path)) {
      let url
      try { url=new URL(href) } catch { invalid() }
      if (!/(^|\.)(github\.com|githubusercontent\.com)\.?$/i.test(url.hostname)) return
      local=url.pathname
    }
    let decoded
    try { decoded=decodeURIComponent(local).replaceAll('\\','/') }
    catch { invalid() }
    // Local policy paths are ASCII. Reject ambiguous second decodes, control
    // characters and lookalikes instead of trying to enumerate confusables.
    if (/[^ -~]|[%?#]/.test(decoded) || /^file:/i.test(decoded)) invalid()
    const portable=posix.normalize('/'+decoded.replaceAll(' ','')).split('/')
      .map(p=>p.replace(/^\.+|\.+$/g,'').toLowerCase()).filter(Boolean)
    const reserved=portable.includes('decisions') && portable.includes('stability')
    if (local!==path) {
      // Blob, raw, API and branch URLs can have different prefixes.
      if (reserved && /\/cstmr-ai\/cork(?:\.git)?\//.test('/'+portable.join('/')+'/')) invalid()
      return
    }

    // A leading slash can denote a repository path or the absolute path of
    // this checkout. Reject symlinks before ".." or a missing final component.
    const relative=decoded.startsWith(base+'/') ? decoded.slice(base.length) : decoded
    let current=relative.startsWith('/') ? base : dirname(ledger)
    for (const part of relative.split('/')) {
      if (!part || part==='.') continue
      current=resolve(current,part)
      if (current!==base && !current.startsWith(base+sep)) invalid()
      if (lstatSync(current,{throwIfNoEntry:false})?.isSymbolicLink()) invalid()
    }
    const real=lstatSync(current,{throwIfNoEntry:false}) ? realpathSync(current) : current
    const file=files.get(real)
    if (file) {
      if (written!=='../'+decisions+file || href!==written) invalid()
      return file
    }
    if (real===directory || real.startsWith(directory+sep))
      throw Error('Missing or linked compatibility record in '+decisions)
    // Also reserve the directory spelling on case-sensitive checkouts and
    // under other roots (including absolute checkout paths and GitHub URLs).
    if (reserved) invalid()
  }
}

function htmlLinks(source,visit) {
  const fragment=parseFragment(source,{sourceCodeLocationInfo:true,onParseError:error=>{
    if (error.code==='duplicate-attribute') invalid()
  }})
  for (const node of fragment.childNodes) {
    if (node.tagName==='h2' || node.tagName==='base') invalid()
    for (const {name,value} of node.attrs??[]) {
      if (name==='srcset') {
        for (const item of value.split(',')) visit(item.trim().split(/\s+/)[0],value)
      }
      if (name!=='href' && name!=='src') continue
      const location=node.sourceCodeLocation.attrs[name]
      const raw=source.slice(location.startOffset,location.endOffset).replace(/^[^=]+=\s*/,'').replace(/^(['"])(.*)\1$/s,'$2')
      visit(value,raw)
    }
  }
}

export function ledgerEntries(root,approvals) {
  const ledger=recordPath(root,'lang/DECISIONS.md')
  const source=decode(readFileSync(ledger)).replace(/\r\n?/g,'\n')
  const lines=source.split('\n')
  const decision=resolver(root,ledger,approvals)
  // Parse only. Never render. Inspect even file: links normally filtered by
  // markdown-it, and keep Markdown inside HTML blocks visible to the gate.
  const md=new MarkdownIt({html:true,linkify:true}).disable('html_block')
  md.validateLink=()=>true
  md.normalizeLink=href=>href
  const parse=md.helpers.parseLinkDestination
  md.helpers={...md.helpers,parseLinkDestination(source,start,end) {
    const result=parse(source,start,end)
    if (result.ok) {
      const raw=source.slice(start,result.pos)
      // Includes unused and shadowed reference definitions. Only the actual
      // link token below attaches a definition to a section.
      decision(result.str,raw.startsWith('<') ? raw.slice(1,-1) : raw)
    }
    return result
  }}

  const entries=new Map()
  let links
  function visit(href,raw) {
    const file=decision(href,raw)
    if (file) {
      if (!links) invalid()
      links.add(file)
    }
  }
  // The site treats HTML as text. Also inspect Markdown it can see inside
  // a raw tag or comment, without applying the HTML pass's text checks twice.
  function inspect(html) {
    md.set({html,linkify:html})
    links=undefined
    const tokens=md.parse(source,{})
    for (const [index,token] of tokens.entries()) {
      if (token.type==='heading_open') {
        const line=lines[token.map[0]]
        if (token.tag==='h2') {
          const match=/^## ([1-9][0-9]*)\. \S/.exec(line)
          if (!match || token.level!==0 || token.markup!=='##') invalid()
          const number=Number(match[1])
          if (!Number.isSafeInteger(number)) invalid()
          if (!html && entries.has(number)) throw Error('Duplicate decision §'+number)
          if (html && !entries.has(number)) invalid()
          links=entries.get(number)??new Set()
          entries.set(number,links)
        } else if (/^\d+[.)]/.test(tokens[index+1].content.normalize('NFKC'))) invalid()
      }
      // A numeric Setext lookalike parses as a list followed by a rule.
      if (token.type==='hr' && /^\d+\. /.test(lines[token.map[0]-1])) invalid()
      if (token.type!=='inline') continue
      for (const child of token.children) {
        if (child.type==='link_open') visit(child.attrGet('href'))
        if (child.type==='image') visit(child.attrGet('src'))
        if (child.type==='html_inline') htmlLinks(child.content,visit)
        if (html && child.type==='text') {
          // Broken inline destinations (notably embedded spaces and controls)
          // must not silently become prose. Code spans and fences are separate.
          if (/\]\(|^##|^\[[^\]]+\]:/m.test(child.content)) invalid()
          for (const match of child.content.matchAll(/<([^<>]*\/[^<>]*)>/g)) visit(match[1])
        }
      }
    }
  }
  inspect(false)
  inspect(true)
  return entries
}
