// Markdown editions of the documentation for agents and other text readers.
// They come from the same sources and inventories as the HTML pages.
import { posix } from 'node:path'
import MarkdownIt from 'markdown-it'
import { parser, Table } from '@lezer/markdown'
import { catalog, commandInfo } from '../lang/project/help.mjs'

const md = new MarkdownIt({html:false})
export const markdownPath = path=>path.replace(/\.html(?=$|#)/,'.md')

// markdown-it provides block line numbers. Lezer gives the exact source range
// of each destination, including those in reference definitions and tables.
const markdown = parser.configure(Table)
export function relink(source,change) {
  let result = '', cursor = 0
  markdown.parse(source).iterate({enter({name,node,from,to}) {
    if (name!=='URL' || node.parent.name==='Autolink') return
    const dest = md.helpers.parseLinkDestination(source,from,to)
    if (!dest.ok || dest.pos!==to) return
    const href = md.normalizeLink(dest.str)
    if (!md.validateLink(href)) return
    const target = change(href)
    if (target===href) return
    if (source[from]==='<') { from++; to-- }
    result += source.slice(cursor,from)+target
    cursor = to
  }})
  return result+source.slice(cursor)
}

const fence = (lang,text)=>'~~~'+lang+'\n'+text.replace(/\n$/,'')+'\n~~~'

export function cliMarkdown() {
  return ['# CLI commands','',
    'In a checkout, substitute `node lang/cork` for `cork`. In an application, use `npx --no-install cork`.','',
    ...catalog.flatMap(({name})=>{
      const {usage,summary,notes,examples,options,execution} = commandInfo(name)
      return ['<a id="'+name+'"></a>','','## cork '+name,'',summary+'. Execution scope: '+execution+'.','',fence('text',usage),'',
        ...notes.flatMap(n=>[n,'']),
        ...Object.entries(options).map(([key,value])=>'- `'+key+'` '+value),
        ...(examples.length?['',fence('sh',examples.join('\n'))]:[]),'']
    })].join('\n')
}

export function libraryMarkdown(page,pages) {
  if (!page.entries) return ['# Standard library','',
    ...pages.slice(1).map(p=>'- ['+p.key+']('+posix.basename(markdownPath(p.path))+') '+p.description),''].join('\n')
  return ['# '+page.label,'',page.description,'',
    page.key==='Prelude'?'Use the short names. No import is needed.':'Put `import '+page.key+'` at the top of your module.','',
    ...page.entries.flatMap(item=>['## '+item.name,'',item.summary,'',fence('text',item.signature),'',fence('crk',item.source),''])
  ].join('\n')
}

const intro = [
  '# Cork','',
  '> Cork is a typed language that compiles to JavaScript. It is being built so that module boundaries, data ownership and protected decisions are part of what a program means, checked by the compiler. Use Node.js 24 and the cork command. Keep .crk and crk.json.','',
  'Use the installed @cstmr-ai/cork archive or node lang/cork from a source checkout. The unscoped npm package cork is unrelated.','',
  'Run cork learn prompts to list agent tasks or cork learn prompt first for a complete example.',''
]

// Translations, generated indexes and project history add length without
// teaching the language, so the single file leaves them out.
const notLanguage = ['getting-started-es','az','index','migration','upgrading','stability','feedback',
  'why-cork','evaluating','benchmarks','roadmap','design','case-studies','governance','licence']
const inFull = page=>['agent','cli','spec'].includes(page.key) || page.group==='Standard library' || page.group==='Modules' ||
  (page.file?.startsWith('docs/') && !notLanguage.includes(page.key))

// pages is a list of {path, key, label, group, file, markdown}.
export function llmsFiles(pages) {
  const size = text=>Math.max(1,Math.round(Buffer.byteLength(text)/1024))+' KB'
  const item = p=>'- ['+p.label+']('+markdownPath(p.path)+') '+size(p.markdown)
  const full = ['agent','cli','spec']
  const included = [...full.map(key=>pages.find(p=>p.key===key)),...pages.filter(p=>!full.includes(p.key) && inFull(p))]
  const all = [...intro,...included.map(p=>{
    const path = markdownPath(p.path)
    const body = relink(p.markdown,href=>/^[a-z]+:/i.test(href)?href:
      href.startsWith('#')?path+href:posix.join(posix.dirname(path),href))
    return '---\n\nSource: '+path+'\n\n'+body.trim()+'\n'
  })].join('\n')
  const guides = pages.filter(p=>p.file?.startsWith('docs/') && p.key!=='index')
  const modules = pages.filter(p=>p.group==='Standard library' || p.group==='Modules')
  const index = [...intro,
    'Every link below is Markdown. Read the agent guide first, then only the pages your task needs.',
    'The same documentation in one file: [llms-full.txt](llms-full.txt) '+size(all)+'.','',
    '## Reference','',...['agent','cli','spec','interop','samples'].map(key=>item(pages.find(p=>p.key===key))),'',
    '## Guides','',...guides.map(item),'',
    '## Standard library','',...modules.map(item),''
  ].join('\n')
  return {index,full:all}
}
