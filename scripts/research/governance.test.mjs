import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {governance} from '../../lang/feedback/governance.mjs'

const read=name=>readFileSync(new URL(name,import.meta.url),'utf8')
test('inactive templates require independent current owner approval and existing Actions jobs',()=>{
  const plan=JSON.parse(read('github/administration.json'))
  const rules=JSON.parse(read('github/main.ruleset.json'))
  assert.equal(plan.mode,'review-only')
  assert.equal(plan.project.visibility,'private')
  assert.equal(plan.project.name,governance.board)
  assert.deepEqual(['main',...plan.environments],governance.protected)
  assert.equal(plan.prevent_self_review,true)
  assert.equal(plan.allow_admin_bypass,false)
  assert.equal(plan.automated_publication,false)
  assert.equal(plan.actions.default_workflow_permissions,governance.defaultPermissions)
  assert.equal(plan.actions.can_approve_pull_request_reviews,false)
  assert.equal(plan.reviewers.length,1)
  assert.equal(read('github/CODEOWNERS.template').trim(),'* @'+plan.reviewers[0])
  assert.deepEqual(rules.conditions.ref_name,{include:['refs/heads/main'],exclude:[]})
  assert.deepEqual(rules.bypass_actors,[])
  const params=name=>rules.rules.find(x=>x.type===name).parameters
  const review=params('pull_request')
  assert.equal(review.required_approving_review_count,1)
  assert.ok(review.require_code_owner_review && review.require_last_push_approval && review.dismiss_stale_reviews_on_push)
  const checks=params('required_status_checks')
  assert.ok(checks.strict_required_status_checks_policy)
  assert.deepEqual(checks.required_status_checks.map(c=>c.context),['build-and-test','synthetic'])
  for (const {context,integration_id} of checks.required_status_checks) {
    assert.equal(integration_id,15368)
    assert.ok(read('../../.github/workflows/'+(context==='synthetic'?'research':'pages')+'.yml').includes('\n  '+context+':'))
  }
})
