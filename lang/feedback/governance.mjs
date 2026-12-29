// An offline model of the proposed GitHub checks. Nothing here authenticates
// a GitHub identity, grants repository access or performs an external action.
import {proposal} from './proposals.mjs'
import {choice,count,object,validate,uuid} from './schema.mjs'

const moves = {
  draft: ['investigating','deferred','declined'],
  investigating: ['proposed','deferred','declined'],
  proposed: ['approved','deferred','declined'],
  approved: ['implemented','deferred'],
  implemented: ['verified','investigating'],
  verified: ['release-approved','investigating'],
  'release-approved': ['released','investigating'],
  released: ['measured','investigating'],
  measured: ['investigating'], deferred: ['investigating'], declined: []
}
export const governance = {
  schema:'cork.governance/1', simulation:true,
  board:'Cork Language Evolution', transitions:moves,
  labels:['correctness','compatibility','friction','opportunity','positive'],
  protected:['main','release','public-disclosure','collection-policy','administrators'],
  requiredChecks:['compatibility','regressions','privacy','rollback'],
  defaultPermissions:'read', publication:false
}
export const login={type:'string',pattern:'^[a-zA-Z0-9][a-zA-Z0-9-]{0,38}$'}
const sha={type:'string',pattern:'^[a-f0-9]{40}$'}
const revision={type:'string',pattern:'^[a-f0-9]{64}$'}
export const decision=object({
  draft:revision, previous:uuid, reviewer:login, author:login,
  state:choice(Object.keys(moves).join(' ')), change:choice('A B C D E'),
  commit:sha, proposal, measurement:object({metric:choice('failures attempts milliseconds lines'),before:count,after:count}), reason:choice('reproduce evidence duplicate insufficient experiment fix retest regression delivery outcome'),
  checks:object(Object.fromEntries(governance.requiredChecks.map(key=>[key,{type:'boolean'}])))
},['draft','reviewer','author','state','change','reason'])

export function assessDecision(owner,draft,history,input) {
  validate(decision,input)
  if (input.proposal && input.state!=='proposed') throw Error('Attach proposal only when proposing')
  if ((input.state==='measured')!==!!input.measurement) throw Error('Record a before and after at measurement')
  const last=history.at(-1)
  if (input.reviewer!==owner || input.author.toLowerCase()===owner.toLowerCase())
    throw Error('Independent owner review required')
  if (input.draft!==draft || input.previous!==last?.id ||
      !moves[last?.state??'draft'].includes(input.state)) throw Error('Stale or invalid review transition')
  const delivery=['implemented','verified','release-approved','released','measured']
  if (['approved',...delivery].includes(input.state) && ['D','E'].includes(input.change))
    throw Error('Incompatible change requires a separate support decision')
  if (last && !['investigating','proposed'].includes(input.state) &&
      (last.change!==input.change || last.author!==input.author)) throw Error('Reassess changed scope')
  if (delivery.includes(input.state)) {
    if (!input.commit || (input.state!=='implemented' && last.commit!==input.commit))
      throw Error('Expected the assessed implementation commit')
    if (input.state!=='implemented' && !governance.requiredChecks.every(k=>input.checks?.[k]))
      throw Error('Missing required checks')
  }
  return input
}

// This projection is a preview only. Never copy receipt IDs or text to Issues.
export function issuePreview(item) {
  return {simulation:true,project:governance.board,title:'Investigate Cork '+item.queue+' signal',
    labels:['needs-review','area:'+item.queue],state:item.state,
    checklist:['Independent synthetic reproduction','Compatibility class and alternatives',
      'Acceptance test and rollback','Separate approval before public disclosure']}
}

// A projection of a GitHub pull request, reviews and required check runs.
// A future trusted integration must fetch these facts itself. Local JSON is
// untrusted, so this dry run never grants repository permissions.
export function githubReview(owner,event) {
  const pr=event.pull_request
  const head=validate(sha,pr.head.sha)
  const reviewer=validate(login,owner).toLowerCase()
  const reasons=[]
  if (pr.base.ref!=='main' || pr.state!=='open' || pr.draft!==false) reasons.push('target')
  if (validate(login,pr.user.login).toLowerCase()===reviewer) reasons.push('self-review')
  const reviews=event.reviews.filter(r=>r.user.login.toLowerCase()===reviewer)
  const latest=reviews.sort((a,b)=>a.id-b.id).at(-1)
  if (latest?.state!=='APPROVED' || latest.commit_id!==head) reasons.push('owner')
  for (const name of governance.requiredChecks) {
    const run=event.check_runs.filter(c=>c.head_sha===head && c.name===name)
      .sort((a,b)=>a.id-b.id).at(-1)
    if (run?.status!=='completed' || run.conclusion!=='success') reasons.push(name)
  }
  return {simulation:true,eligible:!reasons.length,reasons,publication:false}
}
