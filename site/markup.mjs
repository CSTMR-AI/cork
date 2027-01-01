import { posix } from 'node:path'
import { guideStart, libraryStart, playground } from './pages.mjs'

export const escape = value=>String(value).replace(/[&<>"']/g,c=>({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
})[c])
export const slug = s=>s.toLowerCase().trim().replace(/[^\p{L}\p{N}\s_-]/gu,'').replace(/\s/g,'-')
export const rootFor = path=>'../'.repeat(path.split('/').length-1)
export const linkFrom = (path,target)=>posix.relative(posix.dirname(path),target)
const shapes = {
  moon:'<path d="M20.7 14A9 9 0 0 1 10 3.3 9 9 0 1 0 20.7 14Z"/>',
  sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M19 5l-1 1M6 18l-1 1"/>',
  search:'<circle cx="10.7" cy="10.7" r="6.9"/><path d="m16 16 5 5"/>',
  menu:'<path d="M4 6h16M4 12h16M4 18h16"/>',
  close:'<path d="m6 6 12 12M6 18 18 6"/>',
  book:'<path d="M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1Zm0 0v14"/>',
  play:'<path d="m7 4 12 8-12 8Z" fill="currentColor" stroke-width="1.5"/>',
  copy:'<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 5V3H4v12h1"/>',
  ok:'<path d="m4 13 5 5L20 6"/>',
  link:'<path d="m10 14 4-4m-3 7-2 2a4.2 4.2 0 1 1-6-6l5-5a4 4 0 0 1 5.5 0M13 7l2-2a4.2 4.2 0 1 1 6 6l-5 5a4 4 0 0 1-5.5 0"/>',
  terminal:'<path d="m4 5 7 7-7 7m9 0h7"/>',
  download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  restart:'<path d="M4 5v6h6m-6 0a8 8 0 1 1 2 7"/>',
  next:'<path d="M9 5l7 7-7 7"/>',
  previous:'<path d="m15 5-7 7 7 7"/>',
  file:'<path d="M5 3h9l5 5v13H5zM14 3v5h5M9 12h6m-6 4h4"/>',
  branch:'<circle cx="6" cy="5" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="6" cy="19" r="2.5"/><path d="M6 7.5v9M18 8.5c0 7-12 1-12 8"/>',
  plus:'<path d="M5 12h14m-7-7v14"/>',
  edit:'<path d="m4 16 13-13 4 4L8 20l-5 1Zm10-10 4 4"/>'
}
export const icon = name=>'<svg class="icon icon-'+name+'" viewBox="0 0 24 24" aria-hidden="true" focusable="false">'+shapes[name]+'</svg>'

// Never put unescaped code in markup. Paint only complete tokens and retain
// the exact source in textContent for copying and explicit worker execution.
const tokens = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|#[^\n]*|\b(?:module|export|import|end|do|let|in|if|then|else|law|for|when|match|test|expect|type|error|service|provider|foreign|contract|supply|with|needs|fails|fail|attempt|cleanup|ensure|from|const|function|return|async|await|of|true|false|implement|state|satisfies)\b|\b[A-Z]\w*|\b[a-z_]\w*(?=\()|\b\d+(?:\.\d+)?[dn]?\b|\|>|<>|->/g
const sourceLang = new Set(['crk','js','javascript','ts','typescript','json','mjs','mts','cjs'])
export function highlight(source,language='crk') {
  if (!sourceLang.has(language)) return escape(source)
  let html = '', pos = 0
  for (const m of source.matchAll(tokens)) {
    const token = m[0]
    const kind = /^["']/.test(token)?'string': token[0]==='#'?'comment': /^[A-Z]/.test(token)?'type':
      /^\d/.test(token)?'number':source[m.index+token.length]==='('?'call':'keyword'
    html += escape(source.slice(pos,m.index))+'<span class="t-'+kind+'">'+escape(token)+'</span>'
    pos = m.index+token.length
  }
  return html+escape(source.slice(pos))
}

export const copyButton = (label='Copy code')=>'<button type="button" class="icon-button copy" title="'+label+'" aria-label="'+label+'">'+icon('copy')+icon('ok')+'</button>'
export const runButton = '<button type="button" class="run">'+icon('play')+'Run</button>'
const languages = {crk:'Cork',sh:'Terminal',bash:'Terminal',text:'Text',ts:'TypeScript',js:'JavaScript',json:'JSON'}
export function codeBox(source,{lang='text',title,run=false,edit,condensed=false}={}) {
  const label = title || languages[lang] || lang
  const actions = (edit ? '<a class="edit" href="'+escape(edit)+'" aria-label="Edit in playground">'+icon('edit')+'<span>Edit</span></a>' : '')+
    (run?runButton:'')+copyButton()
  return '<div class="snippet'+(condensed?' compact':'')+'">'+
    '<div class="snippet-row"><span class="file-label">'+icon(lang==='sh'?'terminal':'file')+escape(label)+'</span><div class="tools">'+actions+'</div></div>'+
    '<pre tabindex="0"><code class="language-'+escape(lang)+'">'+highlight(source.trimEnd(),lang)+'</code></pre>'+
    (run?'<output class="results" aria-live="polite" hidden></output>':'')+'</div>'
}

// Keep prompts editable without sending any text to a server or compiler.
export function promptBox(source,id,title) {
  // Reflow only the guide’s soft line breaks. Keep command lines and examples intact.
  const isProse = line=>line && !/^(?:node lang\/cork |npx )/.test(line)
  const text = source.trimEnd().split('\n').map((line,i,lines)=>{
    if (!i) return line
    const join = isProse(line) && isProse(lines[i-1]) ? ' ' : '\n'
    return join+line
  }).join('')
  const name = 'prompt-'+escape(id)
  return '<div class="prompt-box" role="group" aria-label="'+escape(title)+'">'+
    '<div class="prompt-actions"><label for="'+name+'">'+icon('edit')+'Edit prompt</label>'+
    '<button type="button" class="prompt-reset" hidden>Reset</button>'+
    '<button type="button" class="prompt-copy">'+icon('copy')+icon('ok')+'Copy prompt</button></div>'+
    '<textarea id="'+name+'" rows="'+text.split('\n').length+'" spellcheck="false" autocapitalize="off" autocorrect="off" autocomplete="off">'+
    escape(text)+'</textarea></div>'
}

function header(active,base,repo) {
  const nav = (key,text,path)=>'<a href="'+base+path+'"'+(key===active?' aria-current="page"':'')+'>'+text+'</a>'
  return '<a class="skip" href="#main">Skip to content</a><header class="mast"><div class="frame nav">'+
    '<a class="logo" href="'+base+'index.html" aria-label="Cork home"><img src="'+base+'assets/mark.svg" width="42" height="42" alt="">cork</a>'+
    '<nav class="navlinks" id="navigation" aria-label="Main">'+nav('docs','Docs',guideStart)+nav('prompts','Prompts','docs/prompts.html')+nav('library','Library',libraryStart)+nav('playground','Playground',playground)+nav('downloads','Downloads','downloads.html')+
    (repo?'<a'+(active==='home'?' id="cta-github"':'')+' href="'+escape(repo)+'">GitHub</a>':'')+'</nav>'+
    '<div class="actions"><button class="search-trigger" aria-label="Search documentation" aria-haspopup="dialog">'+icon('search')+'<span>Search</span><kbd>Ctrl K</kbd></button>'+
    '<button class="icon-button theme" aria-label="Toggle dark mode" title="Toggle dark mode">'+icon('moon')+icon('sun')+'</button>'+
    '<button class="icon-button toggle" aria-controls="navigation" aria-expanded="false" aria-label="Toggle navigation">'+icon('menu')+icon('close')+'</button></div></div></header>'
}
function footer(base,repo) {
  return '<footer><div class="frame footer"><a class="logo" href="'+base+'index.html"><img alt="" width="34" height="34" src="'+base+'assets/mark.svg">cork</a>'+
    '<nav aria-label="Footer"><a href="'+base+guideStart+'">Get started</a><a href="'+base+'downloads.html">Downloads</a><a href="'+base+'docs/contributing.html">Contribute</a>'+
    '<a href="'+base+'docs/changes.html">Changelog</a><a href="'+base+'docs/security.html">Security</a>'+
    (repo?'<a href="'+escape(repo)+'">GitHub</a>':'')+'<a href="'+base+'docs/license.html">ISC license</a></nav></div></footer>'
}

const modal = '<dialog id="finder" aria-label="Search documentation"><div class="findbox">'+icon('search')+
  '<input type="search" id="query" aria-label="Search guides, commands and library" placeholder="Search guides, commands and library" autocomplete="off" autocapitalize="off" spellcheck="false" role="combobox" aria-controls="matches" aria-expanded="true" aria-autocomplete="list">'+
  '<button class="icon-button dismiss" aria-label="Close search">'+icon('close')+'</button></div>'+
  '<p id="match-count" role="status"></p><div id="matches" role="listbox" aria-label="Search results"></div>'+
  '<div class="find-help"><kbd>↑</kbd><kbd>↓</kbd> Select <kbd>Enter</kbd> Open <kbd>Esc</kbd> Close</div></dialog>'

export function layout({path,active,title,description,body,repo='',origin='',compiler=false,markdown}) {
  const base = rootFor(path)
  const label = active==='home'?title:title+' · Cork'
  return '<!doctype html>\n<html lang="en" data-root="'+base+'"><head><meta charset="utf-8">'+
    '<meta name="viewport" content="width=device-width, initial-scale=1">'+
    '<meta http-equiv="Content-Security-Policy" content="default-src \x27self\x27; script-src \x27self\x27 blob:; worker-src blob:; img-src \x27self\x27 data:; base-uri \x27none\x27; object-src \x27none\x27; form-action \x27none\x27">'+
    '<title>'+escape(label)+'</title><meta name="description" content="'+escape(description)+'">'+
    '<meta property="og:title" content="'+escape(label)+'"><meta property="og:description" content="'+escape(description)+'">'+
    '<meta property="og:type" content="website"><meta name="theme-color" content="#fffaf1">'+
    '<meta name="twitter:card" content="summary_large_image"><meta property="og:image" content="'+escape(origin?origin+'/':base)+'assets/social-preview.png">'+
    '<meta property="og:image:alt" content="Cork · Architecture, checked by the compiler. A typed language that compiles to JavaScript.">'+
    (origin?'<link rel="canonical" href="'+escape(origin+'/'+path.replace(/index\.html$/,''))+'">':'')+
    (markdown?'<link rel="alternate" type="text/markdown" href="'+escape(markdown)+'">':'')+
    '<link rel="icon" href="'+base+'assets/mark.svg" type="image/svg+xml">'+
    '<script src="'+base+'assets/theme.js"></script><link rel="stylesheet" href="'+base+'assets/style.css">'+
    '<script defer src="'+base+'assets/search.js"></script>'+(compiler?'<script defer src="'+base+'assets/compiler.js"></script>':'')+
    '<script defer src="'+base+'assets/client.js"></script></head><body class="'+active+'">'+
    header(active,base,repo)+body+footer(base,repo)+modal+
    '<div class="toast" role="status" hidden></div></body></html>'
}
