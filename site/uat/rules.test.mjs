import test from 'node:test'
import assert from 'node:assert/strict'
import { parseHTML } from 'linkedom'
import { chapterPaths, articleContent, assess, releaseIssues, spanishInEnglish, guideLessons, overflow, headlineIssue, midaUnavailable } from './rules.mjs'

const classify = (id,errors)=>assess(id,errors).policy
const missingSymptoms = (id,errors)=>assess(id,errors).missing

test('only the exact page, width and symptom are tolerated',()=>{
  const id = 'UAT-LINKS-02'
  const error = {page:'/examples/recipes/',width:1440,message:'examples/recipes/ returned HTTP 404'}
  assert.equal(classify(id,[error]),'known')
  const prefixed = {...error,page:'/cork/examples/recipes/'}
  assert.equal(assess(id,[prefixed],'/cork/').policy,'known')
  assert.equal(assess(id,[error],'/cork/').policy,'blocking')
  assert.equal(assess(id,[prefixed],'/ork/').policy,'blocking')
  assert.equal(classify(id,[error,error]),'blocking')
  for (const change of [{message:error.message+' timeout'},{message:error.message.replace('404','500')},
    {width:360},{page:'/other/'}]) assert.equal(classify(id,[error,{...error,...change}]),'blocking')
  assert.equal(classify('UAT-LAYOUT-01',[error]),'blocking')
  assert.equal(classify(id,[]),'unexpected pass')
  assert.equal(missingSymptoms(id,[]).length,1)
  assert.deepEqual(missingSymptoms(id,[error]),[])
})

test('Mida resource refusals are distinct from script errors and unrelated hosts',()=>{
  const url = 'https://api-us.mida.so/init/uuid'
  const refusal = 'Failed to load resource: the server responded with a status of 403 ()'
  assert.ok(midaUnavailable(url,refusal))
  assert.ok(!midaUnavailable(url,refusal,'https://api-us.mida.so'))
  assert.ok(midaUnavailable('https://cdn.mida.so/js/optimize.js?test','Failed to load resource: net::ERR_BLOCKED_BY_CLIENT'))
  const failed = 'Failed to load resource: net::ERR_CONNECTION_FAILED'
  assert.ok(midaUnavailable('https://cdn.mida.so/js/optimize.js',failed,'https://corklang.dev'))
  assert.ok(midaUnavailable(url,failed))
  assert.ok(!midaUnavailable(url,'Uncaught TypeError: '+failed))
  assert.ok(!midaUnavailable('https://corklang.dev/',failed))
  for (const other of ['https://corklang.dev/',url.replace('.so/', '.so.example/'),'https://example.org/?'+url,''])
    assert.ok(!midaUnavailable(other,refusal))
  for (const text of ['Uncaught TypeError: 403','Error: '+refusal,refusal.replace('403','404'),'Failed to load resource: invalid script'])
    assert.ok(!midaUnavailable(url,text))
})

test('only the Spanish guide substitutes its own chapter, including behind a prefix',()=>{
  const base = new URL('https://example.org/cork/')
  const [english,spanish,language] = ['getting-started','getting-started-es','language']
    .map(name=>new URL('docs/'+name+'.html',base).href)
  assert.deepEqual(chapterPaths(base,language,[english,language]),[english,language])
  assert.deepEqual(chapterPaths(base,spanish,[spanish,language]),[english,language])
  assert.throws(()=>chapterPaths(base,language,[spanish,language]),/Wrong getting started chapter/)
  assert.throws(()=>chapterPaths(base,spanish,[english,language]),/Wrong getting started chapter/)
})

test('the article comparison retains instructions beside validated download links',()=>{
  const {document} = parseHTML('<article><div class="download">Download the compiler here. '+
    '<a>Descargar Cork 1.2.3</a><a>SHA-256</a></div><div class="snippet">Run</div></article>')
  const {labels,prose} = articleContent(document.querySelector('article'))
  assert.deepEqual(labels,['Descargar Cork 1.2.3','SHA-256'])
  assert.equal(prose.trim(),'Download the compiler here.')
})

test('Spanish playground and generated download copy on English pages blocks',()=>{
  for (const text of ['Haz un cambio y pulsa Run.', 'Get started · HAZ UN CAMBIO Y PULSA RUN.',
    'De las guías','Prueba también','Ejecuta el código para ver los resultados aquí.',
    'Otras descargas','Descomprime el archivo y abre la carpeta cork.','Descargar ZIP del código fuente'])
    assert.ok(spanishInEnglish(text),text)
  for (const text of ['Try a change, then choose Run.', 'Try next', 'Run the code to see results here.',
    'From the guides', 'Use Node.js 24', 'Other downloads'])
    assert.equal(spanishInEnglish(text),undefined)
})

test('English prose and actual guide choices are checked independently',()=>{
  assert.ok(spanishInEnglish('Desde una copia local'))
  assert.ok(spanishInEnglish('Puedes ejecutar este programa en una aplicación.'))
  for (const prose of ['La firma indica qué recibe y qué devuelve la función.',
    'Aunque cambies main, la prueba sigue comprobando el mismo caso.',
    'Conserva el archivo y los datos de la revisión para poder repetir el proceso.',
    'Servicio que proporciona TypeScript'])
    assert.ok(spanishInEnglish(prose),prose)
  assert.ok(!spanishInEnglish('Run the program to see the answer.'))
  assert.ok(!spanishInEnglish('Install Node.js 24 and use npm ci --ignore-scripts.'))

  const lessons = ['Try a program','Prueba un programa']
  const errors = list=>guideLessons(list).map(message=>({message,page:'/playground.html',width:360}))
  assert.equal(classify('UAT-LANG-02',errors(lessons)),'blocking')
  assert.equal(classify('UAT-LANG-02',errors(lessons.slice(1))),'blocking')
  assert.deepEqual(guideLessons(lessons.slice(0,1)),[])
})

test('release checks follow the target roadmap including planned work',()=>{
  const data = {
    band:'Developer preview 1.2.3',version:'1.2.3',build:'Cork 1.2.3 · commit abc',preview:'Developer preview 1.2.3 · Available today',
    summary:'M0 through M1 are available',headings:['M0 · A — Available today','M1 · B — Available today','M2 · C — Planned'],
    cards:['M0','M1','M2'],badges:[
      ['preview','Available today','available'],['M0','Available today','available'],
      ['M1','Available today','available'],['M2','Planned','planned'],['feature','Opaque types today','available']
    ]
  }
  assert.deepEqual(releaseIssues(data),[])
  for (const change of [
    {version:'1.2.4'}, {band:'Developer preview 1.2.4'}, {preview:data.preview+' Planned'},
    {badges:[...data.badges,['preview','Planned','planned']]},
    {summary:'M0 through M2 are available'},
    {cards:['M0','M1']}, {headings:data.headings.slice(0,2)},
    {badges:data.badges.slice(1)}, {badges:data.badges.map(([id,label,state])=>[id,label,id==='M2'?'available':state])}
  ]) assert.ok(releaseIssues({...data,...change}).length,JSON.stringify(change))
})

test('reject document, viewport, container and intrinsic overflow independently',()=>{
  const box = {scrollWidth:486,clientWidth:486,left:5,right:491,top:5,bottom:800,
    parent:{left:5,right:491,top:5,bottom:800},documentWidth:1000}
  const viewport = {width:1000,height:800}
  assert.equal(overflow(360,360),undefined)
  assert.match(overflow(360,361),/361.*360/)
  assert.equal(headlineIssue(box,viewport,'sample'),undefined)
  for (const change of [{scrollWidth:487},{left:-1},{right:1001},{top:-1},{bottom:801},{clientWidth:0},
    {documentWidth:1001},{left:4},{right:492},{top:4},{parent:{...box.parent,bottom:799}}])
    assert.ok(headlineIssue({...box,...change},viewport,'sample'))
})

test('baseline and published headlines block even the old four-pixel overflow',()=>{
  const box = {scrollWidth:490,clientWidth:486,left:56,right:542,top:144,bottom:363,
    parent:{left:56,right:542,top:144,bottom:819},documentWidth:1000}
  for (const clientWidth of [486,470,1,0]) {
    const issue = headlineIssue({...box,clientWidth},{width:1000,height:900},'Architecture is part of the program.')
    for (const id of ['UAT-HERO-01','UAT-HERO-02'])
      assert.equal(classify(id,[{page:'/',width:1000,...issue}]),'blocking')
  }
})

const sentence = 'A strict language for cheeky agents who need to check every change before sharing their work with the team.'
const wrapped = {clientWidth:614,scrollWidth:614,left:50,right:664,top:166,bottom:962.97,
  parent:{left:50,right:664,top:166,bottom:1600},documentWidth:1280}
const heroIssue = change=>headlineIssue({...wrapped,...change},{width:1280,height:900},sentence)

test('a wrapped headline may continue below the fold at either desktop width',()=>{
  assert.equal(heroIssue({}),undefined)
  assert.equal(headlineIssue({...wrapped,clientWidth:643,scrollWidth:643,right:693,bottom:1036.67,
    parent:{...wrapped.parent,right:693},documentWidth:1440},{width:1440,height:900},sentence),undefined)
  assert.equal(classify('UAT-HERO-03',[]),'pass')
})

test('vertical clipping by an overflow ancestor blocks the headline',()=>{
  const outer = {name:'section',top:0,bottom:1200}
  for (const overflowY of ['hidden','clip','scroll','auto']) {
    const inner = {...outer,overflowY}
    assert.equal(heroIssue({ancestors:[inner]}),undefined)
    for (const change of [{top:167},{bottom:962}]) {
      const issue = heroIssue({ancestors:[inner,{...outer,overflowY,...change}]})
      assert.match(issue.message,/clipped by section/)
      assert.equal(classify('UAT-HERO-03',[{page:'/',width:1280,...issue}]),'blocking')
    }
  }
  assert.equal(heroIssue({ancestors:[{...outer,overflowY:'visible',bottom:900}]}),undefined)
})

test('measure the top against the document even after scrolling',()=>{
  const above = {top:-10,parent:{...wrapped.parent,top:-10}}
  assert.match(heroIssue(above).message,/above document top/)
  assert.equal(heroIssue({...above,scrollY:10}),undefined)
})

test('a fixed-height headline must not hide its own wrapped lines',()=>{
  const lines = {scrollHeight:1000,clientHeight:797}
  assert.equal(heroIssue({...lines,overflowY:'visible'}),undefined)
  for (const overflowY of ['hidden','clip','scroll','auto'])
    assert.match(heroIssue({...lines,overflowY}).message,/clipped by h1/)
})

test('collapsed and horizontally overflowing substitutions block even below the fold',()=>{
  for (const change of [{right:50.61},{right:56},{clientWidth:1,scrollWidth:1,right:51},{bottom:wrapped.top},
    {scrollWidth:615},{documentWidth:1281},
    {left:-1,parent:{...wrapped.parent,left:-1}},{right:1281,parent:{...wrapped.parent,right:1281}}]) {
    const issue = heroIssue(change)
    assert.ok(issue,JSON.stringify(change))
    assert.equal(classify('UAT-HERO-03',[{page:'/',width:1280,...issue}]),'blocking')
  }
})

test('the preview contradiction and stale range now block independently',()=>{
  const id = 'UAT-STATUS-01'
  const badges = [['preview','AVAILABLE TODAY','available'],['preview','PLANNED','planned']]
  const data = {
    version:'0.2.0-preview.3',build:'Cork 0.2.0-preview.3 · commit abc',band:'Developer preview 0.2.0-preview.3',
    preview:'Developer preview 0.2.0-preview.3 · AVAILABLE TODAY PLANNED · see the status · Stability Charter · How Cork evolves',
    summary:'M0 through M4 are available in this development build. The released preview on main is still 0.1.0-preview.2.',
    cards:[],headings:[],badges
  }
  for (let i=0;i<6;i++) {
    data.cards.push('M'+i)
    data.headings.push('M'+i+' — Available today')
    badges.push(['M'+i,'AVAILABLE TODAY','available'])
  }
  const errors = change=>releaseIssues({...data,...change}).map(issue=>({page:'/',width:360,...issue}))
  assert.equal(errors().length,2)
  for (const error of errors()) assert.equal(classify(id,[error]),'blocking')
  assert.equal(classify(id,[]),'pass')
  for (const change of [{badges:badges.slice(2)},{badges:badges.slice(1)},{version:'0.3'},
    {badges:[...badges,badges[0]]},{badges:[['preview','AVAILABLE TODAY','planned'],...badges.slice(1)]},
    {headings:data.headings.slice(0,4)},{summary:data.summary.replace('M4','M3')},
    {badges:[...badges,['M1','PLANNED','planned']]}])
    assert.equal(classify(id,errors(change)),'blocking')
})

test('a different roadmap set blocks even with the same number of available milestones',()=>{
  const available = ['M0','M1','M2','M3','M4','M6']
  const issues = releaseIssues({
    version:'1.2.3',build:'Cork 1.2.3 · commit abc',band:'Developer preview 1.2.3',
    preview:'Developer preview 1.2.3 · AVAILABLE TODAY',summary:'M0 through M4 are available',
    cards:available,headings:available.map(id=>id+' — Available today'),
    badges:['preview',...available].map(id=>[id,'AVAILABLE TODAY','available'])
  })
  assert.equal(issues.length,1)
  assert.equal(classify('UAT-STATUS-01',[{page:'/',width:1440,...issues[0]}]),'blocking')
})
