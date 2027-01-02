import { spawnSync } from 'node:child_process'
import pkg from '../package.json' with {type:'json'}
import MarkdownIt from 'markdown-it'
import { posix } from 'node:path'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { catalog, commandInfo } from '../lang/project/help.mjs'
import { escape, icon, slug, linkFrom, rootFor, codeBox, highlight, promptBox } from './markup.mjs'
import { spanishPlayground } from '../lang/playground/spanish.mjs'
import { guides, playground, libraryStart, startGuides, spanishDownloads } from './pages.mjs'
import { relink, markdownPath } from './llm.mjs'

// An extracted archive may itself be inside an unrelated Git checkout.
const root = new URL('../',import.meta.url)
const revision = existsSync(new URL('.git',root)) &&
  spawnSync('git',['rev-parse','--short=12','HEAD'],{cwd:root,encoding:'utf8'}).stdout?.trim()
const buildLabel = 'Cork '+pkg.version+' · commit '+(revision || 'unavailable')
const edition = '<div class="crumb">'+escape(buildLabel)+'</div>'
const repository = pkg.repository.url.replace(/^git\+/,'').replace(/\.git$/,'')

function feedback({path,editFile,file}) {
  const source = editFile || file
  const edit = repository+'/edit/develop/'+source.split('/').map(encodeURIComponent).join('/')
  const issue = new URL(repository+'/issues/new')
  issue.searchParams.set('title','Docs feedback for '+path+' ('+buildLabel+')')
  issue.searchParams.set('body',[
    'Page — '+path, 'Source — '+source, buildLabel, '',
    'What was unclear or incorrect?', '', 'What did you expect to find?', ''
  ].join('\n'))
  return '<p class="page-feedback">'+link(edit,'Edit this page')+
    link(issue.href,'Report a documentation problem')+'</p>'
}

const md = new MarkdownIt({html:false,typographer:false,linkify:false})
const docs = new Map(guides.map(p=>[p.file,p.path]))
docs.set('lang/project/agent.md','docs/starter-guide.html')
docs.set('README.md','index.html')
docs.set('lang/examples/reference',libraryStart)
const link = (href,label,css='')=>'<a class="'+css+'" href="'+escape(href)+'">'+escape(label)+'</a>'
const textOf = token=>(token.children || []).map(c=>c.content).join('') || token.content
const inventory = new Map()
export function headings() { return inventory }

// Article headings and their anchors retain section numbers.
const lessonTitle = heading=>heading.replace(/^\d+[.)]\s+/,'')

// The same relative links work in a checkout, behind a subdirectory and in
// an extracted offline site. Linked source files get a read-only viewer.
const localPlayground = 'http://127.0.0.1:4173/playground.html#'
function destination(page,href,files,routes) {
  if (page.key==='az' && routes.has(href)) return linkFrom(page.path,routes.get(href))
  if (/^(?:[a-z]+:|#)/i.test(href)) return href
  const [target,hash] = href.split('#')
  const source = posix.normalize(posix.join(posix.dirname(page.file),decodeURI(target))).replace(/\/$/,'')
  if (source.startsWith('../') || !existsSync(source)) throw new Error(page.file+' links to missing '+source)
  if (source==='assets/social-preview.png') return linkFrom(page.path,source)
  let route = docs.get(source)
  if (source==='lang/playground/README.md' && page.guide) {
    const exercise = startGuides[page.key]?.lesson || (page.key==='effects' && 'Print preview')
    return linkFrom(page.path,playground)+(exercise?'#'+encodeURIComponent(lessonTitle(exercise)):'')
  }
  if (source==='README.md' && hash==='read-the-docs-offline') return linkFrom(page.path,'docs/contributing.html')+'#work-on-documentation'
  if (!route) {
    route = 'source/'+source+(statSync(source).isDirectory()?'/index.html':'.html')
    files.set(source,route)
  }
  return linkFrom(page.path,route)+(hash?'#'+hash:'')
}

function lessonHeading({page,heading,sampleLinks}) {
  if (page.guide) return heading || page.label
  if (page.key==='standard-library') return 'Count words with Dict'
  if (page.key==='samples') {
    const name = 'Sample '+heading.split('.')[0]
    return sampleLinks.has(name) && name
  }
  if (page.key==='agent') return 'Agent guide · '+heading
}

md.renderer.rules.fence = (tokens,i,opts,env)=>{
  const token = tokens[i]
  const lang = token.info.trim().split(/\s/)[0] || 'text'
  if (lang==='prompt') return promptBox(token.content,token.info.trim().split(/\s+/)[1],env.heading)
  const options = {lang}
  const heading = token.info.trim()==='crk' && lessonHeading(env)
  if (heading) {
    if (env.page.key!=='agent' && env.lessons.some(row=>(row.legacyName ?? row.name)===heading))
      throw new Error('Duplicate playground lesson '+heading)
    // Numbered sections can share a title, and agent topics can have several files.
    const base = lessonTitle(heading)
    let name = base, n = 1
    while (env.lessons.some(row=>row.name===name)) name = base+' '+(++n)
    const legacy = base===heading ? {} : {legacyName:heading}
    const language = startGuides[env.page.key]?.lang ?? 'en'
    const prompt = language==='es' ? spanishPlayground.lesson : 'Try a change, then choose Run.'
    env.lessons.push({name,...legacy,lang:language,source:token.content,summary:env.page.label+' · '+prompt})
    options.run = true
    options.edit = linkFrom(env.page.path,playground)+'#'+encodeURIComponent(name)
  }
  return codeBox(token.content,options)
}
md.renderer.rules.table_open = ()=>'<div class="table-scroll" tabindex="0"><table>'
md.renderer.rules.table_close = ()=>'</table></div>'
md.renderer.rules.heading_open = (tokens,i,opts,env,self)=>{
  env.heading = textOf(tokens[i+1])
  return self.renderToken(tokens,i,opts)
}
md.renderer.rules.heading_close = (tokens,i,opts,env,self)=>{
  const id = tokens[i-2].attrGet('id')
  return (tokens[i].tag!=='h1'?'<a class="anchor" aria-label="Link to this section" href="#'+escape(id)+'">'+icon('link')+'</a>':'')+
    self.renderToken(tokens,i,opts)
}

const status = ({pending,gap})=>gap ? 'Known gap · '+gap : pending ? 'Pending' : 'Implemented'

function architectureTable({cases},page,search) {
  const rows = cases.map(item=>{
    const {milestone,id,description} = item
    const anchor = 'case-'+slug(id)
    search.push([id,page.label,page.path+'#'+anchor,[milestone,description,status(item)].join(' ')])
    return '<tr id="'+anchor+'"><td>'+escape(milestone)+'</td><td><code>'+escape(id)+'</code></td><td>'+
      escape(description)+'</td><td>'+escape(status(item))+'</td></tr>'
  })
  return md.renderer.rules.table_open()+
    '<thead><tr><th>Milestone</th><th>Case</th><th>Behaviour under test</th><th>Status</th></tr></thead>'+
    '<tbody>'+rows.join('')+'</tbody>'+md.renderer.rules.table_close()
}

export function fromMarkdown(page,{search,files,lessons,download,routes,report,twins}) {
  let raw = readFileSync(page.file,'utf8').replace(/^---\n[\s\S]*?\n---\n/,'')
  if (page.file==='LICENSE') raw = '# ISC license\n\n'+raw.replace(/^ISC License\n\n/,'')
  const env = {page,lessons,sampleLinks:new Set()}, tokens = md.parse(raw,env), ids = new Set(), links = new Map()
  let title = page.label, description = '', first = true
  const toc = []
  for (const [i,t] of tokens.entries()) {
    if (t.type==='heading_open') {
      const heading = textOf(tokens[i+1])
      const base = slug(heading)
      let id = base, n = 0
      while (ids.has(id)) id = base+'-'+(++n)
      ids.add(id)
      t.attrSet('id',id)
      if (t.tag==='h1') title = heading
      if (t.tag==='h2') toc.push({id,heading})
      if (t.tag==='h2' || t.tag==='h3') {
        search.push([heading,page.label,page.path+'#'+id,page.group])
      }
    }
    if (t.type==='paragraph_open' && first) {
      first = false
      description = textOf(tokens[i+1]).slice(0,225)
      t.attrSet('class','lead')
    }
    for (const child of t.children || []) {
      if (child.type==='image') {
        const src = child.attrGet('src')
        if (src && !links.has(src) && !/^(?:[a-z]+:|#|\/)/i.test(src))
          links.set(src,linkFrom(page.path,posix.join(posix.dirname(page.file),src)))
      }
      if (child.type!=='link_open') continue
      const href = child.attrGet('href')
      if (page.key==='samples' && href.startsWith(localPlayground)) {
        // The Markdown link opts the sample into Run and points to the same
        // lesson in portable builds, with no dependency on a local server.
        const hash = href.slice(localPlayground.length)
        env.sampleLinks.add(decodeURIComponent(hash))
        child.attrSet('href',linkFrom(page.path,playground)+'#'+hash)
      } else child.attrSet('href',destination(page,href,files,routes))
      links.set(href,child.attrGet('href'))
    }
  }
  inventory.set(page.file,ids)
  search.push([title,page.group,page.path,description])
  let html = md.renderer.render(tokens,md.options,env)
  // The Markdown edition keeps the source text and follows the site's links.
  let markdown = relink(raw,href=>{
    const target = links.get(href) ?? href
    const [path,hash] = target.split('#')
    const twin = path && !/^[a-z]+:/i.test(path) && twins.has(posix.join(posix.dirname(page.path),path))
    return twin?markdownPath(path)+(hash===undefined?'':'#'+hash):target
  })
  if (page.key==='implementation') {
    html += architectureTable(report,page,search)
    markdown += '\n| Milestone | Case | Behaviour under test | Status |\n| --- | --- | --- | --- |\n'+
      report.cases.map(c=>'| '+[c.milestone,'`'+c.id+'`',c.description,status(c)]
        .map(cell=>cell.replaceAll('|','\\|')).join(' | ')+' |').join('\n')+'\n'
  }
  const base = rootFor(page.path)
  if (page.key==='prompts' && download.source) {
    html = html.replace(/(<h2 id="build-your-first-cork-program">.*?<\/h2>)/,match=>match+
      '<div class="prompt-download"><a download href="'+base+'downloads/'+download.source+'">'+icon('download')+'Download the Cork source ZIP</a></div>')
  }
  const start = startGuides[page.key]
  if (start) {
    const es = start.lang==='es'
    const afterHeading = (id,extra)=>{
      const heading = '<h2 id="'+id+'">'
      if (!html.includes(heading)) throw new Error('Missing heading '+id+' in '+page.file)
      const end = html.indexOf('</h2>',html.indexOf(heading))+5
      html = html.slice(0,end)+extra+html.slice(end)
    }
    if (download.source) afterHeading(start.checkout,
      '<div class="download"><a class="button plain" download href="'+base+'downloads/'+download.source+'">'+icon('download')+
      (es?spanishDownloads.archive:'Download source ZIP')+'</a>'+
      '<a href="'+base+'downloads.html">'+(es?spanishDownloads.other:'Other downloads')+'</a></div><p>'+
      (es?spanishDownloads.unzip:'Unzip the archive and open the <code>cork</code> folder.')+'</p>')
    afterHeading(start.install,
      '<div class="download"><a class="button primary" download href="'+base+'downloads/'+download.filename+'">'+icon('download')+
      (es?spanishDownloads.compiler:'Download')+' Cork '+escape(download.version)+'</a>'+
      '<a href="'+base+'downloads/SHA256SUMS.txt">SHA-256</a></div>')
    const languages = guides.filter(g=>startGuides[g.key]).map(g=>{
      const {lang,name} = startGuides[g.key]
      return '<a lang="'+lang+'" hreflang="'+lang+'" href="'+linkFrom(page.path,g.path)+'"'+
        (g.key===page.key?' aria-current="page"':'')+'>'+name+'</a>'
    })
    html = '<nav class="languages" aria-label="Language">'+languages.join(' · ')+'</nav>'+
      '<div lang="'+start.lang+'">'+html+'</div>'
  }
  if (download.extension && ['vscode','tooling'].includes(page.key)) {
    html = html.replace('</h1>','</h1><div class="download"><a class="button primary" download href="'+base+'downloads/'+download.extension+'">'+icon('download')+'Download Cork for VS Code</a>'+
      '<a href="'+base+'downloads/SHA256SUMS.txt">SHA-256</a></div>')
  }
  if (page.key==='offline') {
    html = html.replace('</h1>','</h1><div class="download"><a class="button primary" href="'+base+playground+'">Open playground</a>'+
      '<a download href="'+base+'downloads/cork-playground.html">Save standalone HTML</a></div>')
  }
  return {title,description,toc,html,markdown}
}

export function cliPage(page,search) {
  const title = 'CLI commands'
  const description = 'Inspect the command, flags, examples and execution scope for your installed compiler.'
  const toc = []
  search.push([title,'Reference',page.path,description])
  let html = '<h1>'+title+'</h1><p class="lead">'+description+'</p><p>In a checkout, substitute <code>node lang/cork</code> for <code>cork</code>. In an application, use <code>npx --no-install cork</code>. Get this list in the terminal with <code>cork help</code>.</p>'+
    '<p>Execution scope describes whether a command can run your code or initialize adapters. Static commands can still write files when requested.</p>'
  for (const {name} of catalog) {
    const {usage,summary,notes,examples,options,execution} = commandInfo(name)
    toc.push({id:name,heading:name})
    search.push(['cork '+name,'CLI',page.path+'#'+name,summary+' '+Object.keys(options).join(' ')])
    html += '<section class="command"><h2 id="'+name+'"><a href="#'+name+'">cork '+name+'</a></h2>'+
      '<p>'+escape(summary)+'. <span class="scope">'+escape(execution)+'</span></p>'+
      codeBox(usage,{title:'Usage',lang:'text'})+notes.map(n=>'<p>'+escape(n)+'</p>').join('')
    if (Object.keys(options).length) html += '<dl class="options">'+Object.entries(options)
      .map(([key,value])=>'<dt><code>'+escape(key)+'</code></dt><dd>'+escape(value)+'</dd>').join('')+'</dl>'
    if (examples.length) html += codeBox(examples.join('\n'),{title:'Examples',lang:'sh'})
    html += '</section>'
  }
  return {title,description,html,toc}
}

export function libraryPage(page,pages,search) {
  const home = page.key==='index'
  const title = home?'Standard library':page.label
  const count = pages.reduce((n,p)=>n+(p.entries?.length || 0),0)
  const description = home?count+' operations, each with a runnable example. Find one by name, type or task.':page.description
  const toc = []
  let html = '<h1>'+title+'</h1><p class="lead">'+escape(description)+'</p>'
  search.push([title,'Library',page.path,description])
  if (home) {
    html += '<p>Press <kbd>/</kbd> to search. Try <code>round money</code>, <code>List.range</code> or <code>Text -&gt; Bool</code>. At the terminal, try <code>cork find "round money"</code>.</p>'+
      '<div class="module-list">'+pages.slice(1).map(p=>'<a href="'+linkFrom(page.path,p.path)+'"><span><b>'+p.key+'</b> <small>'+p.entries.length+'</small></span>'+escape(p.description)+'</a>').join('')+'</div>'
  } else {
    html += page.key==='Prelude'?'<p>Use the short names in your program. The prefix here identifies prelude entries in search results.</p>':
      '<p>Put <code>import '+page.key+'</code> at the top of your module.</p>'
    for (const item of page.entries) {
      const id = slug(item.name)
      toc.push({id,heading:item.name.slice(page.key.length+1)})
      search.push([item.name,'Library',page.path+'#'+id,item.summary+' '+item.signature])
      html += '<section class="operation"><h2 id="'+id+'"><a href="#'+id+'">'+escape(item.name)+'</a></h2>'+
        '<p>'+escape(item.summary)+'</p><pre tabindex="0" class="signature"><code>'+highlight(item.signature)+'</code></pre>'+
        // The playground declines SignIn's host binding, so its examples offer no way there.
        codeBox(item.source,{lang:'crk',title:'Example',...page.key!=='SignIn' &&
          {run:true,edit:'../'+playground+'#'+encodeURIComponent(item.name)}})+'</section>'
    }
  }
  return {title,description,html,toc}
}

export function article(page,pages,{html,toc=[],label=page.label},library=false) {
  const base = rootFor(page.path)
  // The translation occupies the same chapter as the original.
  pages = pages.filter(p=>!startGuides[p.key] || p.key===(startGuides[page.key] ? page.key : 'getting-started'))
  const groupings = Object.groupBy(pages,p=>p.group)
  const sidebar = Object.entries(groupings).map(([group,rows])=>'<div class="nav-group"><b>'+escape(group)+'</b>'+
    rows.map(row=>'<a href="'+base+row.path+'"'+(row.path===page.path?' aria-current="page"':'')+'>'+escape(row.label)+'</a>').join('')+'</div>').join('')
  const current = pages.findIndex(p=>p.path===page.path)
  const step = (target,previous)=>target?'<a href="'+base+target.path+'" rel="'+(previous?'prev':'next')+'">'+icon(previous?'previous':'next')+
    '<span><small>'+(previous?'Previous':'Next')+'</small>'+escape(target.label)+'</span></a>':''
  const next = current<0?'':'<nav class="pagination" aria-label="Read on">'+step(pages[current-1],true)+step(pages[current+1],false)+'</nav>'
  const trail = library?'Library':'Documentation'
  const index = library?libraryStart:'docs/index.html'
  const links = toc.map(x=>link('#'+x.id,x.heading)).join('')
  return '<div class="frame columns">'+
    '<details class="mobile-nav"><summary>'+icon('menu')+trail+' menu</summary><nav aria-label="Browse chapters">'+sidebar+'</nav></details>'+
    '<aside class="side"><nav aria-label="Chapters">'+sidebar+'</nav></aside>'+
    '<main id="main" tabindex="-1" class="prose"><div class="crumb">'+link(base+index,trail)+icon('next')+escape(page.group)+'</div>'+edition+html+feedback(page)+next+'</main>'+
    '<aside class="toc">'+(links?'<nav aria-label="On this page"><b>On this page</b>'+links+'</nav>':'')+'</aside></div>'
}

export function sourceBody(page,body) {
  return '<main class="frame prose source-view" id="main" tabindex="-1"><div class="crumb">'+link(rootFor(page.path)+'docs/index.html','Documentation')+icon('next')+
    'Source</div>'+edition+'<h1>'+escape(page.label)+'</h1>'+body+feedback(page)+'</main>'
}
