import test from 'node:test'
import assert from 'node:assert/strict'
import { assess, releaseIssues, spanishInEnglish, guideLessons, overflow, headlineIssue, midaUnavailable } from './rules.mjs'

const classify = (id,errors)=>assess(id,errors).policy
const missingSymptoms = (id,errors)=>assess(id,errors).missing

test('only the exact page, width and symptom are tolerated',()=>{
  const id = 'UAT-LINKS-02'
  const error = {page:'/examples/recipes/',width:1440,message:'examples/recipes/ returned HTTP 404'}
  assert.equal(classify(id,[error]),'known')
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
  for (const other of ['https://corklang.dev/',url.replace('.so/', '.so.example/'),'https://example.org/?'+url,''])
    assert.ok(!midaUnavailable(other,refusal))
  for (const text of ['Uncaught TypeError: 403','Error: '+refusal,refusal.replace('403','404'),'Failed to load resource: invalid script'])
    assert.ok(!midaUnavailable(url,text))
})

test('English prose and actual guide choices are checked independently',()=>{
  assert.ok(spanishInEnglish('Desde una copia local'))
  assert.ok(spanishInEnglish('Puedes ejecutar este programa en una aplicación.'))
  assert.ok(!spanishInEnglish('Run the program to see the answer.'))
  const lessons = ['Try a program','Prueba un programa']
  const errors = list=>guideLessons(list).map(message=>({message,page:'/playground.html',width:360}))
  assert.equal(classify('UAT-LANG-02',errors(lessons)),'known')
  assert.deepEqual(missingSymptoms('UAT-LANG-02',errors(lessons)).map(s=>s.width),[1440])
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

test('hero measurements are reported but only the same headline, location and overflow kinds are known',()=>{
  const box = {scrollWidth:490,clientWidth:486,left:56,right:542,top:144,bottom:363,
    parent:{left:56,right:542,top:144,bottom:819},documentWidth:1000}
  const issue = (change={},text='Architecture is part of the program.')=>({
    page:'/',width:1000,...headlineIssue({...box,...change},{width:1000,height:900},text)
  })
  const changed = issue({scrollWidth:507,clientWidth:484})
  assert.match(changed.message,/scrollWidth 507px, clientWidth 484px/)
  for (const id of ['UAT-HERO-01','UAT-HERO-02']) {
    assert.deepEqual(assess(id,[changed]),{policy:'known',missing:[]})
    for (const error of [issue({left:55}),issue({clientWidth:0}),issue({},'Other'),
      {...issue(),width:1024},{...issue(),page:'/other/'},{page:'/',width:1000,message:changed.message}])
      assert.equal(classify(id,[error]),'blocking')
    assert.equal(classify(id,[issue(),changed]),'blocking')
    assert.equal(classify(id,[issue(),{page:'/',width:1000,message:'Screenshot failed'}]),'blocking')
    assert.equal(classify(id,[]),'unexpected pass')
  }
  assert.equal(classify('UAT-HERO-03',[changed]),'blocking')
})

test('forced headlines require the full set of overflow kinds regardless of metrics or order',()=>{
  const id = 'UAT-HERO-03'
  const box = {scrollWidth:899,clientWidth:379,left:38,right:417,top:144,bottom:200,
    parent:{left:38,right:417,top:144,bottom:679},documentWidth:937}
  const failure = change=>({page:'/',width:768,...headlineIssue({...box,...change},
    {width:768,height:900},'A strict language for cheeky agents')})
  const changed = failure({scrollWidth:916,clientWidth:378,documentWidth:954})
  assert.match(changed.message,/document scrollWidth 954px/)
  assert.equal(classify(id,[changed]),'known')
  changed.signature.overflow.reverse()
  assert.equal(classify(id,[changed]),'known')
  assert.equal(missingSymptoms(id,[changed]).length,17)
  for (const change of [{documentWidth:768},{scrollWidth:379},{right:418}])
    assert.equal(classify(id,[failure(change)]),'blocking')
})

test('mobile overflow must cross the same viewport edges',()=>{
  const id = 'UAT-HERO-03'
  const box = {scrollWidth:740,clientWidth:740,left:-190,right:550,top:100,bottom:200,
    parent:{left:-190,right:550,top:100,bottom:600},documentWidth:550}
  const failure = change=>({page:'/',width:360,...headlineIssue({...box,...change},
    {width:360,height:800},'A strict language for cheeky agents')})
  assert.equal(classify(id,[failure()]),'known')
  assert.equal(classify(id,[failure({left:0})]),'blocking')
  assert.equal(classify(id,[failure({right:360})]),'blocking')
})

test('only the reproduced preview contradiction and stale range are exempt',()=>{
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
  assert.equal(classify(id,errors()),'known')
  const reworded = errors({preview:data.preview.replace(/see the status.*/,'release notes'),
    summary:'M0 through M4 are available now.',headings:data.headings.toReversed()})
  assert.equal(classify(id,reworded),'known')
  assert.ok(reworded.some(e=>e.message.includes('release notes')))
  const partial = errors({summary:'M0 through M5 are available'})
  assert.equal(classify(id,partial),'known')
  const missing = missingSymptoms(id,partial).filter(s=>s.width===360)
  assert.equal(missing.length,1)
  assert.deepEqual(missing[0].signature.summaryRange,['M0','M4'])
  assert.equal(classify(id,[...reworded,...partial]),'blocking')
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
