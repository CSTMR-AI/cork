import MarkdownIt from 'markdown-it'

const markdown=new MarkdownIt()

// Preserve link positions so we can read both the displayed list and the
// list of destinations. Formatting tokens themselves have no text.
function inline(tokens) {
  let text='',start,href
  const links=[]
  for (const token of tokens) {
    switch (token.type) {
      case 'link_open':
        start=text.length
        href=token.attrGet('href')
        break
      case 'link_close':
        links.push({start,end:text.length,href})
        break
      case 'image':
        text+=inline(token.children).text
        break
      case 'softbreak': case 'hardbreak':
        text+=' '
        break
      default:
        text+=token.content
    }
  }
  return {text,links}
}

function* blocks(source) {
  const env={}
  const tokens=markdown.parse(source,env)
  for (const [i,token] of tokens.entries()) {
    if (token.type==='inline') {
      const open=tokens[i-1]
      const heading=open.type==='heading_open' && open.level===0 && open.tag==='h2'
      yield {...inline(token.children),heading}
    } else if (token.type==='fence' || token.type==='code_block') {
      // Examples can declare a class, but cannot create headings or approvals.
      const [body]=markdown.parseInline(token.content,env)
      yield {...inline(body.children),example:true}
    }
  }
}

function words(text) {
  // Keep dotted initials together (e.g. is not E) and preserve sentence stops.
  return text.toLowerCase()
    .replace(/(decisions?\.md#\d+(?:\.\d+)*)-[a-z][\w-]*/g,'$1')
    .replace(/!\[/g,'[').replace(/['’"“”‘`*_]/g,'').replace(/[()[\]{}]/g,' ')
    .match(/decisions?\.md\b|(?:\p{L}\.){2,}|[\p{L}\p{N}]+(?:\.\d+)*|§+|[^\s]/gu)??[]
}

const labels=new Set(['class','classes','classification','classified','reclassified','reclassification'])
const modifiers=new Set([':', '=', 'is','are','was','becomes','now','currently','explicitly','as'])
const negatives=new Set(['not','no','neither','nor','isnt','without'])
const conjunctions=new Set(['and','or','nor','&'])
const range=word=>word==='to' || word==='through' || /^\p{Dash_Punctuation}$/u.test(word)
const separator=word=>[',',';','/'].includes(word) || conjunctions.has(word) || range(word)

function declarations(text) {
  const levels=new Set()
  // Only a complete negative predicate denies the class. In particular a
  // parenthesis or a qualification about some builds cannot erase a label.
  const tokens=words(text.replace(/(^|[.!?]\s+|\n)class\s+[a-e]\s+(?:does not apply|is not applicable)(?=[.!?]|\n|$)/gi,'$1'))
  for (let i=0;i<tokens.length;i++) {
    if (!labels.has(tokens[i])) continue
    let before=i-1
    if (['a','an'].includes(tokens[before])) before--
    const negated=negatives.has(tokens[before])
    let j=i+1
    while (modifiers.has(tokens[j]) || range(tokens[j])) j++
    if (tokens[j]==='an') j++
    if (tokens[j]==='class') j++
    while (/^[a-e]$/.test(tokens[j])) {
      if (!negated) levels.add(tokens[j].toUpperCase())
      i=j++
      while (separator(tokens[j])) j++
      if (conjunctions.has(tokens[j-1]) && tokens[j]==='class') j++
    }
  }
  return levels
}

export function ledgerEntries(source) {
  const entries=new Map()
  let entry
  for (const {heading,text,links,example} of blocks(source)) {
    const number=heading && Number(text.match(/^(\d+)\./)?.[1])
    if (number) {
      if (entries.has(number)) throw Error('Duplicate decision §'+number)
      entry={lines:[],links:new Set()}
      entries.set(number,entry)
    }
    if (!entry) continue
    entry.lines.push(text)
    if (!example) for (const {href} of links) entry.links.add(href)
  }
  for (const entry of entries.values()) entry.levels=declarations(entry.lines.join('\n'))
  return entries
}

const filename=word=>word==='decisions.md' || word==='decision.md'
const decision=word=>word==='decision' || word==='decisions'
const section=word=>['section','sections','#','§','§§'].includes(word)
function unresolved() {
  throw Error('Expected numbered lang/DECISIONS.md reference')
}

// Parse every item with the same grammar, including repeated section labels.
// Yield ranges lazily so the caller can stop at the first missing entry.
function* references(tokens,ledger) {
  let lastEnd=-1
  for (let i=0;i<tokens.length;i++) {
    const marker=tokens[i]
    const explicit=filename(marker) || marker==='§§' || (ledger && marker==='§')
    if (!explicit && !decision(marker)) continue
    // A trailing filename can qualify the list on its left (§55 of ...).
    const qualifier=filename(marker) && ['of','in'].includes(tokens[lastEnd]) &&
      /^(?:lang\/)?$/.test(tokens.slice(lastEnd+1,i).join(''))
    let j=i+1
    while ([':',',','-'].includes(tokens[j])) j++
    let previous,interval=false
    for (;;) {
      const start=j
      if (previous && decision(tokens[j])) j++
      while (section(tokens[j])) j++
      if (!/^\d+(?:\.\d+)*$/.test(tokens[j])) {
        if (j!==start || interval || (explicit && !qualifier && !previous)) unresolved()
        break
      }
      const number=Number(tokens[j++].split('.')[0])
      if (!Number.isSafeInteger(number) || !number) unresolved()
      if (interval) {
        if (number<previous) throw Error('Invalid decision range §'+previous+'–'+number)
        while (previous<number) yield ++previous
      } else yield number
      previous=number
      lastEnd=j
      i=j-1
      if (!separator(tokens[j])) break
      interval=range(tokens[j++])
      if (conjunctions.has(tokens[j])) j++
    }
  }
}

// A linked label and its fragment can name different entries. Check both
// readings in context, so even [first](...)–[last](...) includes the middle.
function* linkedSections(parts) {
  let visible='',targets='',ledger=false
  for (const {text,links} of parts) {
    let labels=text,destinations=text
    for (const {href,start,end} of links.toReversed()) {
      const link=decodeURIComponent(href)
      if (!/\bdecisions?\.md\b/i.test(link)) continue
      ledger=true
      const fragment=link.split('#')[1]
      if (fragment===undefined) continue
      const number=fragment.match(/^(\d+)(?:\.\d+)*(?:-|$)/)?.[1]
      if (!number) unresolved()
      destinations=destinations.slice(0,start)+' §'+number+' '+destinations.slice(end)
      if (/^(?:.*\/)?decisions?\.md$/i.test(text.slice(start,end))) labels=labels.slice(0,start)+' §'+number+' '+labels.slice(end)
    }
    visible+=labels+'\n'
    targets+=destinations+'\n'
  }
  const tokens=words(visible)
  let found=false
  for (const number of references(tokens,ledger || tokens.some(filename))) {
    found=true
    yield number
  }
  if (targets!==visible) yield* references(words(targets),true)
  else if (ledger && !found) unresolved()
}

export function assessmentProse(source) {
  const parts=[...blocks(source)]
  return {levels:declarations(parts.map(part=>part.text).join('\n')),sections:linkedSections(parts)}
}
