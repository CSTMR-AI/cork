// A document is ordinary Markdown on GitHub. One map gives it a stable site
// URL, sidebar label and previous/next position when the web edition builds.
const chapters = [
  ['Start here', [
    ['getting-started','Get started'],
    ['prompts','Agent prompts'],
    ['why-cork','Why Cork?'],
    ['adoption','Adopt one rule'],
    ['migration','Move from Crk']
  ]],
  ['Learn Cork', [
    ['language','Read a program'],
    ['types','Model the data'],
    ['effects','Effects and failures'],
    ['testing','Tests and laws'],
    ['services','Services and timeouts'],
    ['javascript','JavaScript & TypeScript'],
    ['data','Decode external data']
  ]],
  ['Develop', [
    ['tooling','Editors and agents'],

    ['stability','Stability Charter'],
    ['troubleshooting','Troubleshooting']
  ]],
  ['Help improve Cork', [
    ['contribute','Contribute feedback'],
    ['privacy','Feedback Privacy Charter'],
    ['feedback','Development evidence'],
    ['governance','Governance'],
    ['intake','Local intake rehearsal','scripts/research/README.md'],
    ['batch-assessment','Batch adoption assessment','scripts/benchmarks/preview-4.md'],
    ['batch-council','Cycle 02 council review','scripts/benchmarks/council-cycle-02.md'],
    ['health','Health and roadmap']
  ]],
  ['Reference', [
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
    ['decisions','Decisions','lang/DECISIONS.md']
  ]],
  ['Project', [
    ['index','Guide index','docs/README.md'],
    ['offline','Offline playground','lang/playground/README.md'],
    ['evaluation','Workflow tests','lang/evaluation/README.md'],
    ['research','Language research','lang/feedback/README.md'],
    ['contributing','Contributing','CONTRIBUTING.md'],
    ['changes','Changelog','CHANGELOG.md'],
    ['releasing','Release packaging','RELEASING.md'],
    ['conduct','Code of conduct','CODE_OF_CONDUCT.md'],
    ['security','Security','SECURITY.md'],
    ['notice','Attribution','NOTICE.md'],
    ['license','License','LICENSE']
  ]]
]
export const guides = chapters.flatMap(([group,items])=>items.map(([key,label,file='docs/'+key+'.md'])=>
  ({group,key,label,file,path:'docs/'+key+'.html',guide:file?.startsWith('docs/') && key!=='index'})))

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
  Date:'Validate calendar dates, calculate intervals and format values.',
  Json:'Parse and decode external data while preserving exact numeric input and error paths.',
  Csv:'Read and write rows with quoted fields, commas and line breaks.',
  Url:'Encode and decode components and query parameters.'
}

export function libraryPages(entries) {
  const groups = Object.groupBy(entries,e=>e.name.split('.')[0])
  return [{path:'library/index.html',key:'index',group:'Standard library',label:'Overview'},
    ...Object.entries(descriptions).map(([key,description])=>({
      group:'Modules',key,label:key,description,path:'library/'+key+'.html',entries:groups[key]
    }))]
}
export const guideStart = guides[0].path
export const libraryStart = 'library/index.html'
export const playground = 'playground.html'
