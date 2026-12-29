import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {assessDecision,issuePreview,githubReview,governance} from './governance.mjs'

test('simulated owner approval is independent, revision-bound and fail closed',()=>{
  const draft='a'.repeat(64), history=[]
  const review=(state,extra={})=>assessDecision('owner',draft,history,{
    reviewer:'owner',author:'research-bot',draft,state,reason:'evidence',change:'B',
    ...(history.length && {previous:history.at(-1).id}),...extra})
  const move=(...args)=>history.push({...review(...args),id:randomUUID()})
  for (const extra of [{reviewer:'agent'},{author:'Owner'},{draft:'b'.repeat(64)},{bypass:true}])
    assert.throws(()=>review('investigating',extra))
  assert.throws(()=>review('approved'))
  move('investigating')
  move('proposed')
  for (const change of ['D','E']) assert.throws(()=>review('approved',{change}))
  move('approved')
  const commit='1'.repeat(40)
  move('implemented',{commit})
  const checks={compatibility:true,regressions:true,privacy:true,rollback:true}
  assert.throws(()=>review('verified',{commit,checks:{...checks,privacy:false}}))
  move('verified',{commit,checks})
  assert.throws(()=>review('release-approved',{commit:'2'.repeat(40),checks}))
  move('release-approved',{commit,checks})
  move('released',{commit,checks})
  assert.throws(()=>review('measured',{commit,checks}))
  move('measured',{commit,checks,measurement:{metric:'failures',before:1,after:0}})
  assert(!JSON.stringify(issuePreview({queue:'friction',state:'draft',raw:'never share'})).includes('never share'))
})

test('GitHub dry run requires current independent approval and all required checks',()=>{
  const sha='a'.repeat(40)
  const event={pull_request:{user:{login:'example-bot'},state:'open',base:{ref:'main'},head:{sha},draft:false},
    reviews:[{id:1,user:{login:'owner'},state:'APPROVED',commit_id:sha}],
    check_runs:governance.requiredChecks.map(name=>({id:1,name,head_sha:sha,status:'completed',conclusion:'success'}))}
  const trial=()=>githubReview('owner',structuredClone(event))
  assert.deepEqual(trial(),{simulation:true,eligible:true,reasons:[],publication:false})
  event.pull_request.draft=true
  assert(!trial().eligible)
  event.pull_request.draft=false
  event.reviews[0].user.login='bot'
  assert(!trial().eligible)
  event.reviews[0].user.login='owner'
  event.pull_request.user.login='OWNER'
  assert(!trial().eligible)
  event.pull_request.user.login='author'
  event.pull_request.head.sha='b'.repeat(40)
  assert.equal(trial().reasons.length,5)
  event.pull_request.head.sha=sha
  event.check_runs.push({...event.check_runs[0],id:2,conclusion:'failure'})
  assert.deepEqual(trial().reasons,['compatibility'])
  event.reviews.push({...event.reviews[0],id:3,state:'CHANGES_REQUESTED'})
  assert(trial().reasons.includes('owner'))
})
