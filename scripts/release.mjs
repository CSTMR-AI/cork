// Local packaging only. This never creates tags, uploads or publishes.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync, globSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { unzipSync, zipSync, strToU8 } from 'fflate'
import { buildSite, out, addBundles } from '../site/build.mjs'
import { root } from './pack.mjs'
import pkg from '../package.json' with {type:'json'}

const git = (...args)=>execFileSync('git',args,{cwd:root,maxBuffer:64*1024*1024})
const head = git('rev-parse','HEAD').toString().trim()
if (git('status','--porcelain','--untracked-files=normal').length)
  throw new Error('The source archive uses HEAD. Commit intended changes first so the downloads match it.')
// Even direct invocations must prove compatibility before writing downloads.
execFileSync(process.execPath,['scripts/stability/check.mjs'],{cwd:root,stdio:'inherit'})
const label = 'cork-'+pkg.version
const target = join(root,'release',label)
mkdirSync(target,{recursive:true})
const output = new Map()
const read = (...parts)=>readFileSync(join(...parts))
function save(name,bytes) {
  if (output.has(name)) throw new Error('Duplicate artifact '+name)
  writeFileSync(join(target,name),bytes)
  output.set(name,createHash('sha256').update(bytes).digest('hex'))
}

// Each output has one enclosing directory. Preserve executable modes on
// Unix, and keep the portable site server independent of npm dependencies.
const archive = git('archive','--format=zip','--prefix=cork/',head)
const portablePages = new Map()
const {download} = await buildSite({sourceArchive:archive,portablePages})
save(label+'-source.zip',archive)
const source = unzipSync(archive)
const stamp = new Date(Number(git('show','-s','--format=%ct',head))*1000)
const zip = files=>zipSync(files,{level:8,mtime:stamp})
const site = {'serve.mjs':read(root,'site/server.mjs')}
for (const file of globSync('**/*',{cwd:out})) {
  const path = file.replaceAll('\\','/')
  if (statSync(join(out,file)).isFile()) site['dist/'+path] = portablePages.get(path) ?? read(out,file)
}
const siteGuide = [
  'Cork documentation '+pkg.version,'','Open dist/index.html in a modern browser.',
  'If your browser blocks local files, use Node.js 24 and run node serve.mjs in this folder.',
  'Open http://127.0.0.1:4173 and press Ctrl+C in the terminal to stop the server.',
  'The site works offline. The standalone editor is in dist/downloads/cork-playground.html.',''
].join('\n')
site['README.txt'] = strToU8(siteGuide)
save(label+'-docs.zip',zip({'cork-docs':site}))
for (const name of [download.filename,'cork-playground.html',download.extension].filter(Boolean))
  save(name,read(out,'downloads',name))
const snapshot = Object.fromEntries(Object.entries(source).filter(([path])=>!path.endsWith('/')).map(([path,bytes])=>
  [path,[bytes,{os:3,attrs:(/^cork\/lang\/(?:cork|crk)$/.test(path)?0o100755:0o100644)<<16}]]))
const intro = [
  '# Cork '+pkg.version,'','Cork evolves. You set the pace.','',
  '## Try it in the browser','',
  'Open [the website](cork-docs/dist/index.html) or [the standalone playground](cork-docs/dist/downloads/cork-playground.html).',
  'If your browser blocks local files, [serve the docs on localhost](cork-docs/README.txt).','',
  '## Start with an agent','',
  'Open the [starter prompts](cork/docs/prompts.md). Give your agent the Cork source folder and the first prompt, or pick the full rewrite prompt for an existing application.','',
  '## Try it locally','',
  'With Node.js 24, open a terminal in the cork directory. No package install is needed.','',
  '~~~sh','node lang/cork init hello','node lang/cork run hello','node lang/cork verify hello --all --fresh','~~~','',
  'Expect 42 and a passing test. Read [the project overview](cork/README.md) and [the guides](cork/docs/README.md).','',
  '## Use it in another application','',
  'See [the install guide](cork/docs/getting-started.md). The versioned compiler archive is in cork-docs/dist/downloads/.',
  'Verify downloads against [the checksums](cork-docs/dist/downloads/SHA256SUMS.txt).','',
  'Source commit '+head+'. See [the license](cork/LICENSE) and [attribution](cork/NOTICE.md).',''
].join('\n')
save(label+'.zip',zip({[label]:{...snapshot,'cork-docs':site,'START-HERE.md':strToU8(intro)}}))
addBundles(download,target)
save('REVISION.txt',head+'\n')
const checks = [...output].map(([name,digest])=>digest+'  '+name).join('\n')+'\n'
writeFileSync(join(target,'SHA256SUMS.txt'),checks)
console.log('Packed '+output.size+' files and checksums in '+target)
