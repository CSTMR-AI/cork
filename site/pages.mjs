// A document is ordinary Markdown on GitHub. One map gives it a stable site
// URL, sidebar label and previous/next position when the web edition builds.
const chapters = [
  ['Start here', [
    ['getting-started','Get started'],
    ['getting-started-es','Primeros pasos'],
    ['prompts','Agent prompts'],
    ['why-cork','Why Cork?'],
    ['adoption','Adopt one rule'],
    ['typescript','Cork for TypeScript developers'],
    ['benchmarks','Benchmarks'],
    ['examples','Examples gallery'],
    ['guarantees','Guarantees and limits'],
    ['evaluating','Evaluate Cork']
  ]],
  ['Learn Cork', [
    ['tutorial','Ship a card receipt'],
    ['language','Read a program'],
    ['idioms','Cork idioms'],
    ['types','Model the data'],
    ['effects','Effects and failures'],
    ['testing','Tests and laws'],
    ['services','Services and timeouts'],
    ['javascript','JavaScript & TypeScript'],
    ['internationalization','Internationalization'],
    ['data','Decode external data'],
    ['http','Call an HTTP service'],
    ['requests','Answer web requests'],
    ['modules','Nested modules'],
    ['tables','Owned tables']
  ]],
  ['Develop', [
    ['tooling','Editors and agents'],
    ['debugging','Debug a program'],
    ['performance','Performance tuning'],
    ['documenting','Document your modules'],
    ['capabilities','Security and capabilities','docs/security.md'],
    ['sharing','Share code'],
    ['deployment','Deploy a build'],
    ['feedback','Development evidence'],
    ['stability','Stability Charter'],
    ['recipes','npm recipes'],
    ['upgrading','Upgrade Cork'],
    ['troubleshooting','Troubleshooting']
  ]],
  ['Reference', [
    ['az','A–Z index'],
    ['syntax','Syntax reference'],
    ['glossary','Glossary'],
    ['diagnostics','Diagnostic codes'],
    ['cli','CLI commands',null],
    ['compiler','Projects and builds','lang/README.md'],
    ['standard-library','Standard library','lang/stdlib/README.md'],
    ['interop','Interop reference','lang/compiler/README.md'],
    ['verification','Verification','lang/verify/README.md'],
    ['checker','Type checker','lang/checker/README.md'],
    ['editor','Language server','lang/editor/README.md'],
    ['vscode','VS Code','lang/editor/vscode/README.md'],
    ['mcp','MCP server','lang/agent/README.md'],
    ['agent','Agent guide','lang/SKILL.md'],
    ['samples','Sample programs','lang/SAMPLES.md'],
    ['spec','Specification','lang/SPEC.md'],
    ['implementation','Implementation status'],
    ['decisions','Decisions','lang/DECISIONS.md']
  ]],
  ['Project', [
    ['index','Guide index','docs/README.md'],
    ['roadmap','Roadmap'],
    ['design','Design thesis'],
    ['case-studies','Design case studies'],
    ['migration','Move from Crk (historical)'],
    ['offline','Offline playground','lang/playground/README.md'],
    ['evaluation','Workflow tests','lang/evaluation/README.md'],
    ['research','Language research','lang/feedback/README.md'],
    ['contributing','Contributing','CONTRIBUTING.md'],
    ['governance','Governance'],
    ['licence','Licence and versions'],
    ['changes','Changelog','CHANGELOG.md'],
    ['releasing','Release packaging','RELEASING.md'],
    ['conduct','Code of conduct','CODE_OF_CONDUCT.md'],
    ['security','Security','SECURITY.md'],
    ['notice','Attribution','NOTICE.md'],
    ['license','License','LICENSE']
  ]]
]
export const spanishDownloads = {
  archive:'Descargar ZIP del código fuente',
  other:'Otras descargas',
  unzip:'Descomprime el archivo y abre la carpeta <code>cork</code>.',
  compiler:'Descargar'
}

export const startGuides = {
  'getting-started':{lang:'en',name:'English',lesson:'Try a program',checkout:'from-a-checkout',install:'install-in-an-application'},
  'getting-started-es':{lang:'es',name:'Español',lesson:'Prueba un programa',checkout:'desde-una-copia-local',install:'instala-cork-en-una-aplicación'}
}
const generators = {az:'site/az.mjs',cli:'lang/project/help.mjs',diagnostics:'site/diagnostics.mjs'}
export const guides = chapters.flatMap(([group,items])=>items.map(([key,label,file='docs/'+key+'.md'])=>
  ({group,key,label,file,editFile:generators[key],path:'docs/'+key+'.html',guide:file?.startsWith('docs/') && key!=='index'})))

export const descriptions = {
  Trace:'Check required order, forbidden calls and repeated effects in recorded provider events.',
  Prelude:'Functions available without an import. Start with comparisons, arithmetic, traversal and composition.',
  Text:'Trim a greeting, split words, search a string and normalize characters.',
  List:'Build ordered collections, group entries and select values by position.',
  Dict:'Associate keys with values, merge entries and count occurrences.',
  Set:'Keep distinct values and combine or compare sets.',
  Result:'Transform successes and failures, or combine several operations that may fail.',
  Maybe:'Work with values that can be missing and choose defaults explicitly.',
  Number:'Round amounts, work with exact values and convert between numeric types.',
  Money:'Add and compare amounts in the same currency and convert between currencies using explicit rates.',
  Date:'Validate calendar dates, calculate intervals and format values.',
  Json:'Parse and decode external data while preserving exact numeric input and error paths.',
  Csv:'Read and write rows with quoted fields, commas and line breaks.',
  Url:'Encode and decode components and query parameters.',
  HttpClient:'Call an HTTP service and get its status and body text, with typed failures.',
  Logging:'Write structured entries with a level, typed fields and redacted secrets.',
  HttpServer:'Answer web requests with a status, headers and body, and decode JSON input.',
  TimeZone:'Convert instants to named time zones and format them for a locale, with typed failures.',
  SignIn:'Verify a sign-in token through the host and receive an identity that no other module can construct.'
}

export function libraryPages(entries) {
  const groups = Object.groupBy(entries,e=>e.name.split('.')[0])
  return [{path:'library/index.html',editFile:'site/pages.mjs',key:'index',group:'Standard library',label:'Overview'},
    ...Object.entries(descriptions).map(([key,description])=>({
      group:'Modules',key,editFile:'lang/examples/reference/'+key+'Examples.crk',label:key,description,path:'library/'+key+'.html',entries:groups[key]
    }))]
}
export const guideStart = guides[0].path
export const libraryStart = 'library/index.html'
export const playground = 'playground.html'
