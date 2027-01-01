import test from 'node:test'
import assert from 'node:assert/strict'
import { classify, releaseIssues, spanishInEnglish, guideLessons, overflow, headlineFits } from './rules.mjs'

test('only the exact known failure is tolerated and a fix is flagged',()=>{
  const id = 'UAT-LINKS-02', error = 'examples/recipes/ returned HTTP 404'
  assert.equal(classify(id,[error]),'known')
  assert.equal(classify(id,[error,'timeout']),'blocking')
  assert.equal(classify(id,[error.replace('404','500')]),'blocking')
  assert.equal(classify('UAT-LAYOUT-01',[error]),'blocking')
  assert.equal(classify(id,[]),'unexpected pass')
})

test('English prose and actual guide choices are checked independently',()=>{
  assert.ok(spanishInEnglish('Desde una copia local'))
  assert.ok(spanishInEnglish('Puedes ejecutar este programa en una aplicación.'))
  assert.ok(!spanishInEnglish('Run the program to see the answer.'))
  const lessons = ['Try a program','Prueba un programa']
  assert.equal(classify('UAT-LANG-02',guideLessons(lessons)),'known')
  assert.equal(classify('UAT-LANG-02',guideLessons(lessons.slice(1))),'blocking')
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

test('width checks reject even one pixel and check all four headline edges',()=>{
  const box = {scrollWidth:486,clientWidth:486,left:0,right:486,top:5,bottom:800}
  const viewport = {width:1000,height:800}
  assert.equal(overflow(360,360),undefined)
  assert.match(overflow(360,361),/361.*360/)
  assert.equal(headlineFits(box,viewport),true)
  for (const change of [{scrollWidth:489},{left:-1},{right:1001},{top:-1},{bottom:801},{clientWidth:0}])
    assert.equal(headlineFits({...box,...change},viewport),false)
})
