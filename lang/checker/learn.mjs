import { catalog, commandInfo, commandText, indexText } from '../project/help.mjs'
import { readFileSync } from 'node:fs'
import { fingerprint } from '../verify/identity.mjs'

const doc = name => readFileSync(new URL('../'+name,import.meta.url),'utf8')
const topics = ['start','queries','syntax','collections','effects','modules','services','javascript','testing','reference']

const aliases = new Map(Object.entries({
  basics:'start',intro:'start',introduction:'start',quickstart:'start',
  types:'syntax',patterns:'syntax',functions:'syntax',lists:'collections',generics:'modules',interfaces:'modules',
  error:'effects',errors:'effects',blocks:'effects',needs:'effects',fails:'effects',
  imports:'modules',exports:'modules',providers:'services',contracts:'services',
  js:'javascript',ts:'javascript',typescript:'javascript',ffi:'javascript',adapters:'javascript',
  test:'testing',tests:'testing',laws:'testing',verification:'testing',tools:'queries'
}))

// The guide, installed CLI and MCP server all use the same prompt text.
// Topic names select an entry, never a path supplied by the caller.
function agentPrompts() {
  const guide = doc('../docs/prompts.md').replaceAll('\r\n','\n')
  return guide.split(/^## /m).slice(1).flatMap(section=>{
    const block = section.match(/^~~~prompt ([a-z-]+)\n([\s\S]*?)^~~~$/m)
    if (!block) return []
    return [{id:block[1],title:section.split('\n',1)[0],content:block[2].trimEnd()}]
  })
}

// Served from the idioms guide so there is one copy of the table.
function habitsGuide() {
  const section = doc('../docs/idioms.md').replaceAll('\r\n','\n').split(/^(?=## )/m)
    .find(part=>part.startsWith('## Habits to drop\n'))
  if (!section) throw new Error('update Cork habits section')
  // Markdown needs \| inside a table. Readers of the terminal text do not.
  return section.trimEnd().replaceAll('\\|','|')
}

function samples() {
  return [...doc('SAMPLES.md').matchAll(/^## (\d+)\. (.+?)\n[\s\S]*?^~~~crk\n([\s\S]*?)^~~~$/gm)]
    .map(([,id,title,source])=>({id:Number(id),title,source}))
}

export function learn([command,...args],output) {
  const raw = args.join(' ').trim().toLowerCase()
  const target = command==='learn' ? aliases.get(raw) || raw : raw
  const guide = doc('SKILL.md')
  const version = Number(guide.match(/agent guide · version (\d+)/)[1])
  const examples = samples()
  const prompts = agentPrompts()
  const habits = habitsGuide()
  const result = {version,revision:fingerprint(guide,examples,prompts,habits,catalog.map(c=>commandInfo(c.name)))}
  let content
  if (command === 'examples' || /^\d+$/.test(target)) {
    const one = /^\d+$/.test(target)
    const selected = examples.filter(e=>one ? e.id === Number(target) :
      (e.title+'\n'+e.source).toLowerCase().includes(target))
    if (!selected.length) { output.error('no matching sample. Try cork examples'); return 1 }
    result.examples = selected.map(({id,title,source})=>one ? {id,title,source} : {id,title})
    content = result.examples.map(e=>e.id+'. '+e.title+(e.source ? '\n\n'+e.source.trimEnd() : '')).join('\n')
  } else {
    result.topics = [...topics,'habits','prompts']
    const parts = guide.split(/^## /m).slice(1)
    if (parts.length !== topics.length) throw new Error('update Cork guide topic index')
    if (!target) {
      content = [
        'Cork · agent guide '+version,
        'Start in a fresh directory with cork init DIR. From a project root:',
        '  cork doctor                    compiler, project paths, build inventory and adapters',
        '  cork library [MODULE]          list shipped modules and public signatures',
        '  cork find "round money"       find operations by task and get runnable Cork tests',
        '  cork explore                   imports, services, exports and checks',
        '  cork context Module.name       focus on source, related types, callers and checks',
        '  cork edit FILE < patch.json    preview a replacement against a source revision',
        '  cork search "Text -> Bool"     match the type of a value',
        '  cork hole name FILE            infer the type of ?name before filling it',
        '  cork check --suggest --json    inspect errors without running adapters',
        '  cork verify --changed --cases 20  select affected checks during local edits',
        '  cork learn feedback            optional local evidence collection',
        '  cork watch [check|build|verify]   repeat on save',
        '  cork verify --all --fresh      final ordinary checks',
        '  cork verify --summary          distinguish authored, library and generated checks',
        '  cork build                     emit JS and .d.ts files',
        '',
        examples[0].source.trimEnd(),
        '',
        'Write signatures before equations. Use () for zero arguments and do … end for steps.',
        'Ordinary callbacks are pure. Declare services with needs and errors with fails.',
        'Use trusted adapters for build and verify. Run --integration only with intended accounts.',
        'cork learn TOPIC · '+result.topics.join(', '),
        'cork learn habits · read before writing. Spellings from other languages that Cork rejects or reads differently.',
        'cork learn prompts · choose a task. cork learn prompt first · print your first agent prompt.',
        'cork examples WORD · search samples. cork learn 3 · print the checkout sample.',
        'cork learn commands · list commands. cork learn help COMMAND · show options and examples.'
      ].join('\n')
    } else if (target==='habits' || target==='idioms') {
      content = habits
    } else if (target==='prompts' || target==='prompt') {
      result.prompts = prompts.map(({id,title})=>({id,title}))
      content = result.prompts.map(({id,title})=>('cork learn prompt '+id).padEnd(28)+title).join('\n')
    } else if (target.startsWith('prompt ')) {
      const entry = prompts.find(p=>p.id===target.slice('prompt '.length).trim())
      if (!entry) { output.error('unknown prompt. Use cork learn prompts'); return 2 }
      content = entry.content
    } else if (target==='commands') {
      result.commands = catalog
      content = indexText
    } else if (target === 'all') content = guide.trimEnd()
    else if (topics.includes(target)) content = '## '+parts[topics.indexOf(target)].trimEnd()
    else {
      const info = commandInfo(target.replace(/^help\s+/, ''))
      if (!info) { output.error('unknown topic. Use cork learn '+result.topics.join(' | ')+' or cork help COMMAND'); return 2 }
      result.commandInfo = info
      content = commandText(info)
    }
    result.content = content
  }
  output.log(output.json ? JSON.stringify(result) : content)
  return 0
}

export function projectText(result) {
  const {modules,counts} = result
  const lines = [counts.modules+' modules, '+counts.exports+' exported signatures, '+counts.checks+' declared checks']
  for (const m of modules) {
    lines.push('',m.name+(result.entries.includes(m.file) ? ' (entry)' : '')+' · '+m.file)
    if (m.imports.length) lines.push('  imports '+m.imports.join(', '))
    if (m.services.length) lines.push('  services '+m.services.join(', '))
    if (m.adapters.length) lines.push('  foreign '+[...new Set(m.adapters.map(a=>a.specifier))].join(', '))
    if (m.exports.length) lines.push('  exports '+m.exports.map(f=>f.name.slice(m.name.length+1)+
      (f.capabilities ? ' needs ('+f.capabilities.join(', ')+')' : '')).join(', '))
    lines.push('  checks '+m.checks.length)
  }
  lines.push('', 'Use cork show Module.name or cork explore --json for details. Counts describe source, not executed coverage.')
  return lines.join('\n')
}

export function libraryText({modules,target}) {
  const lines = []
  for (const m of modules) {
    if (!target) {
      lines.push(m.name.padEnd(10)+m.exports.length+' operations · '+m.exports.slice(0,5).map(f=>f.name.split('.').at(-1)).join(', '))
      continue
    }
    lines.push((m.name === 'Prelude' ? 'Prelude · always in scope' : 'import '+m.name)+'\n')
    if (m.types.length) lines.push('Types and interfaces · '+m.types.map(t=>t.name).join(', '))
    for (const f of m.exports) lines.push(f.name+' : '+f.type+
      (f.given.length ? ' given '+f.given.join(', ') : '')+
      (f.needs.length ? ' needs '+f.needs.join(', ') : '')+
      (f.fails.length ? ' fails '+f.fails.join(', ') : ''))
  }
  lines.push('', 'Use cork library Text, cork find "split by whitespace" or cork search "Text -> Bool" --library.')
  return lines.join('\n')
}
