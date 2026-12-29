// Public controls only. Uses an isolated temporary data home and fresh projects.
import { mkdtempSync,writeFileSync,rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
const dir=mkdtempSync(join(tmpdir(),'cork-study-'))
const cli=fileURLToPath(new URL('../cork',import.meta.url))
const env={...process.env,CORK_FEEDBACK_HOME:join(dir,'data')}
delete env.CORK_FEEDBACK_SESSION
function run(args,input,compiler=cli) {
  const result=spawnSync(process.execPath,[compiler,...args,'--json'],{env,cwd:dir,input:JSON.stringify(input),encoding:'utf8'})
  if (![0,1].includes(result.status)) throw result.error??Error(result.stderr+result.stdout)
  return JSON.parse(result.stdout)
}
const feedback=(...args)=>run(['feedback',...args])
const file=join(dir,'Main.crk')
const missing='double(x) = x + x\n'
const signature='double : Int -> Int'
try {
  const evidence=[]
  for (const project of ['sample-a','sample-b']) {
    env.CORK_FEEDBACK_SESSION=feedback('start',project,'signature','control','low','1','--synthetic').session
    writeFileSync(file,missing)
    const check=['check',file,'--suggest']
    const after=run(check)
    assert.equal(after.diagnostics[0].code,'MISSING_SIGNATURE')
    const includesExample=r=>r.diagnostics[0].suggestion.includes(signature)
    if (process.argv[2]) {
      const session=env.CORK_FEEDBACK_SESSION
      delete env.CORK_FEEDBACK_SESSION
      const before=run(check,undefined,process.argv[2])
      env.CORK_FEEDBACK_SESSION=session
      console.log(project,{before:includesExample(before),after:includesExample(after)})
    }
    assert.ok(includesExample(after))
    evidence.push(run(['feedback','record'],{category:'diagnostic',topic:'signature',quality:'reproduction',
      expected:'Concrete example',reproduction:missing,confidence:'high'}).id)
    writeFileSync(file,signature+'\n'+missing+'test "double" do\n  expect double(2) == 4\nend\n')
    assert.ok(run(check).ok)
    assert.ok(run(['verify',file,'--fresh']).ok)
    feedback('stop')
    feedback('export',project)
  }
  feedback('combine','all','sample-a','sample-b')
  const c=feedback('report','all').cohorts[0]
  assert.equal(c.diagnostics[0].projects.length,2)
  assert.equal(c.transitions.length,2)
  console.log(c.cohort,{attempts:c.attempts,successes:c.successes,passed:c.checksPassed,reportedMet:c.reportedMet})
  const key='signature-example'
  writeFileSync(join(dir,'proposal'),JSON.stringify({key,evidence,severity:'low',effort:'low',risk:'low',
    problem:'Missing signature hint lacks a worked example in the baseline.',layer:'diagnostics',
    reproduction:missing,workaround:'Look up syntax separately.',hypothesis:'An example may aid repair.',
    solution:'Show a matching declaration and equation.',alternatives:'Link to the guide.',
    assessment:{class:'A',impact:'Hint wording only',evidence:'Missing worked example',migration:'No change',rollback:'Restore prior wording',regression:'feedback.test.mjs'},
    compatibility:'Same diagnostic code and syntax.',alignment:'Learnability without syntax changes.',
    expected:'Example present on both controls.',acceptance:'Example checks and verifies.',
    regression:'feedback.test.mjs',related:[]}))
  feedback('propose','queue','proposal','all')
  for (const [state,reason] of [['accepted','Bounded wording change'],['implemented','checker/explain.mjs'],
    ['verified','Both controls contain example and pass. Agent impact unknown.']])
    feedback('advance','queue',key,state,reason)
  const queue=feedback('backlog','queue')
  assert.equal(queue[0].state,'verified')
  assert.equal(queue[0].compatibilityClass,'A')
  console.log(queue)
} finally { rmSync(dir,{recursive:true,force:true}) }
