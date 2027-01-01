import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { reference } from '../lang/checker/find.mjs'
import { reserved } from '../lang/checker/source.mjs'
import { catalog } from '../lang/project/help.mjs'
import { cases } from './diagnostics.mjs'
import { slug } from './markup.mjs'

const read = file=>readFileSync(new URL('../'+file,import.meta.url),'utf8')

// The parser handles calls, selection, boolean negation and pipes separately.
// Prefix minus shares its spelling with subtraction. The syntax guide and
// docs-examples.test.mjs check both the groups and their actual parses.
function operators() {
  const table = read('lang/checker/parser.mjs').match(/const precedence = \{([^}]+)\}/)[1]
  const infix = table.split(',').map(pair=>pair.trim().match(/^'?([^']+?)'?\s*:\s*\d+$/)[1])
  return [...infix,'()','.','not','|>']
}

export function indexPage(entries) {
  const rows = [], routes = new Map(), files = new Map()
  // GitHub readers land on the corresponding example or command definition.
  // The portable site has dedicated reference pages for those same entries.
  function source(file,prefix,route) {
    if (!files.has(file)) files.set(file,read(file).split('\n'))
    const line = files.get(file).findIndex(s=>s.startsWith(prefix))
    if (line<0) throw new Error('Missing '+prefix+' in '+file)
    const href = '../'+file+'#L'+(line+1)
    routes.set(href,route)
    return href
  }
  function add(name,href,description,key=name) {
    const letter = /^[a-z]/i.test(key) ? key[0].toUpperCase() : 'Symbols'
    rows.push({letter,key:key.toLowerCase(),text:'- [`'+name+'`]('+href+') · '+description})
  }
  for (const {name,summary} of entries) {
    const [module,operation] = name.split('.')
    const href = source('lang/examples/reference/'+module+'Examples.crk','test "'+name+'"','library/'+module+'.html#'+slug(name))
    add(name,href,summary,operation)
  }
  for (const {name,summary} of catalog) {
    const href = source('lang/project/help.mjs',"define('"+name+"',",'docs/cli.html#'+name)
    add('cork '+name,href,summary+'.',name)
  }
  for (const {code,meaning} of cases) add(code,'diagnostics.md#'+slug(code),'Diagnostic. '+meaning)
  for (const word of reserved) add(word,'syntax.md#reserved-words','Reserved word')
  for (const op of operators()) add(op,'syntax.md#operator-precedence','Operator')

  const compare = (a,b)=>a<b ? -1 : a>b ? 1 : 0
  rows.sort((a,b)=>compare(a.key,b.key) || compare(a.text,b.text))
  const groups = Object.groupBy(rows,row=>row.letter)
  const letters = ['Symbols',...Object.keys(groups).filter(k=>k!=='Symbols').sort()]
  const markdown = ['# A–Z index',
    'Look up operations by the name after the dot and commands by the name after `cork`. For example, find `Text.words` under W and `cork check` under C.',
    letters.map(l=>'['+l+'](#'+slug(l)+')').join(' · '),
    'Generated from the library reference, command help, parser, lexer and diagnostic cases. Run `node site/az.mjs` to refresh this page.',
    ...letters.flatMap(l=>['## '+l,groups[l].map(row=>row.text).join('\n')])
  ].join('\n\n')+'\n'
  return {markdown,routes}
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url)
  writeFileSync(new URL('../docs/az.md',import.meta.url),indexPage(reference().entries).markdown)
