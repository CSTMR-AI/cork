import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { escape, layout, icon } from './markup.mjs'

const format = n=>n>=1024*1024?(n/1024/1024).toFixed(1)+' MB':Math.ceil(n/1024)+' KB'

// Local builds include only their own outputs. Release builds can also
// include source. The hosted edition can link the completed ZIPs without
// creating recursive downloads inside the portable copy.
export function writeDownloads(dest,download,{repo,origin,bundles=false}) {
  const {version,filename,extension,source} = download
  const label = 'cork-'+version
  const choices = [
    bundles && [label+'.zip','Complete kit','Source, human guides, compiler, offline editor and all available extras. Unzip and open START-HERE.md.'],
    source && [source,'Source code','Read the compiler, run the test suite or make your first change. Unzip, open the cork directory and follow the README.'],
    [filename,'Compiler for npm','Add Cork to a JavaScript or TypeScript project. Install this local archive as a development dependency.'],
    ['cork-playground.html','Offline playground','Open one HTML file in a modern browser. Try examples, edit a program and run the real checker without installing Node.'],
    bundles && [label+'-docs.zip','Offline documentation','Bring the searchable guides, reference, examples and local server with you. Open the README in the archive to begin.'],
    extension && [extension,'VS Code extension','Choose Install from VSIX in the Extensions view. The extension uses the compiler installed in your project.']
  ].filter(Boolean)
  let manifest = ''
  const links = choices.map(([name,title,summary])=>{
    const bytes = readFileSync(join(dest,'downloads',name))
    const hash = createHash('sha256').update(bytes).digest('hex')
    manifest += hash+'  '+name+'\n'
    return `<li><div><h2>${title}</h2><p>${summary}</p><code>${escape(name)}</code></div>
      <a class="button plain" aria-label="Download ${title}" href="downloads/${escape(name)}" download>${icon('download')}${format(bytes.length)}</a></li>`
  }).join('')
  writeFileSync(join(dest,'downloads/SHA256SUMS.txt'),manifest)
  const title = 'Downloads'
  const description = 'Get Cork for Node.js 24, save the standalone playground or try Cork in your editor.'
  const body = `<main id="main" tabindex="-1" class="frame downloads-page">
    <div class="eyebrow"><i></i>Developer preview ${escape(version)}</div>
    <h1>Download Cork.</h1>
    <p>The compiler runs on Node.js 24. You can also <a class="under" href="playground.html">try Cork in your browser</a> without an install.</p>
    <ul class="artifacts">${links}</ul>
    <div class="choices"><a class="under" href="docs/prompts.html">Agent prompts</a>
    <a class="under" href="docs/getting-started.html">Installation guide</a>
    <a class="under" href="downloads/SHA256SUMS.txt">SHA-256 checksums</a>
    <a class="under" href="docs/changes.html">Release notes</a></div>
  </main>`
  writeFileSync(join(dest,'downloads.html'),layout({title,description,path:'downloads.html',body,active:'downloads',repo,origin}))
}
