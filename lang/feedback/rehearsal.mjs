// Isolated local simulation. No caller-supplied paths, approvals or network.
import {parentPort} from 'node:worker_threads'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {cli} from '../compiler/cli.mjs'
import * as db from './store.mjs'
import {client,sync} from './client.mjs'
import {initInbox,inbox,dashboard,decide} from './intake.mjs'

const root=mkdtempSync(join(tmpdir(),'cork-rehearsal-'))
process.env.CORK_FEEDBACK_HOME=join(root,'operators')
delete process.env.CORK_FEEDBACK_SESSION
const dir=join(root,'receiver')
const simulatedConsent=()=>{}
const file=join(root,'Card.crk')
async function check(source) {
  writeFileSync(file,source)
  const output=[]
  const status=await cli(['check',file,'--suggest','--json'],{log:x=>output.push(x),error:assert.fail})
  const data=JSON.parse(output[0])
  if (status) assert.equal(data.diagnostics[0].code,'MISSING_SIGNATURE')
  return status
}
try {
  mkdirSync(dir,{mode:0o700})
  initInbox(dir,'owner')
  const before='double(n) = n + n\n'
  const after='double : Int -> Int\n'+before
  const measurement={metric:'failures',before:0,after:0}
  for (const project of ['synthetic-a','synthetic-b','synthetic-c']) {
    process.env.CORK_FEEDBACK_SESSION=db.start(project,'card','worker','low',1,true).session
    client(['connect',dir,'linked'],simulatedConsent)
    client(['enable','automatic'],simulatedConsent)
    measurement.before+=await check(before)
    measurement.after+=await check(after)
    db.stop()
  }
  assert.deepEqual(measurement,{metric:'failures',before:3,after:0})
  const receipts=sync().results
  assert.equal(receipts.length,3)
  assert.equal(sync().results.length,0)
  const report=inbox(dir,dashboard)
  const draft=report.drafts.find(d=>d.signal==='diagnostic/MISSING_SIGNATURE')
  assert.equal(draft.linkedProjects,3)
  const proposal={key:'signature-guide',evidence:draft.evidence,problem:'Untyped starter equation',
    severity:'low',layer:'docs',effort:'low',risk:'low',reproduction:before,
    hypothesis:'Including the signature avoids the missing declaration error.',
    workaround:'Supply a signature',solution:after,alternatives:'Show the guide link',
    compatibility:'No language change',alignment:'Teach existing syntax',related:[],
    expected:'Zero failures on the corrected fixture',acceptance:'Three corrected starters check',
    regression:'rehearsal.mjs',assessment:{class:'A',impact:'Example only',evidence:'Three synthetic probes',
      migration:'No migration',rollback:'Restore prior example',regression:'lang/feedback/rehearsal.mjs'}}
  let previous
  const checks={compatibility:true,regressions:true,privacy:true,rollback:true}
  const move=(state,extra={})=>{
    const action={draft:draft.draft,state,reviewer:'owner',author:'example-agent',change:'A',
      reason:'experiment',...(previous && {previous}),...extra}
    previous=inbox(dir,(s,now)=>decide(s,action,now)).id
  }
  move('investigating')
  assert.throws(()=>move('proposed',{proposal:{...proposal,evidence:[]}}))
  move('proposed',{proposal})
  move('approved')
  for (const state of ['implemented','verified','release-approved','released','measured'])
    move(state,{commit:'0'.repeat(40),checks,...(state==='measured' && {measurement})})
  const outcome=client(['receipt',receipts[0].id]).outcomes[0]
  assert.equal(outcome.state,'measured')
  for (const r of receipts) client(['withdraw',r.id])
  assert.equal(inbox(dir,dashboard).cohorts.length,0)
  const result={synthetic:true,simulation:true,network:false,
    projects:draft.linkedProjects,receipts:receipts.length,signal:draft.signal,
    state:outcome.state,measurement,withdrawn:receipts.length,
    limit:'Tests a corrected fixture. No measured agent benefit or actual release.'}
  if (parentPort) parentPort.postMessage(result)
  else console.log(JSON.stringify(result))
} finally { rmSync(root,{recursive:true,force:true}) }
