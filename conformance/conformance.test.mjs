import test from 'node:test'
import assert from 'node:assert/strict'
import { baseline, cases } from './cases.mjs'
import {
  REPORT_SCHEMA,
  cleanEnv,
  evaluate,
  formatReport,
  main,
  normalizeProcessResult,
  parseArgs,
  runProcess,
} from './run.mjs'

const expectedCases = [
  ['flat-import-cycle', 'M0', 'pass'],
  ['opaque-type-protection', 'M0', 'pass'],
  ['explicit-exports', 'M0', 'pass'],
  ['m1-nested-modules', 'M1', 'pass'],
  ['m1-private-internals', 'M1', 'pass'],
  ['m1-nested-cycle', 'M1', 'pass'],
  ['m1-declared-dependencies', 'M1', 'pass'],
  ['m1-catchall-warning', 'M1', 'pass'],
  ['m1-arch-diff', 'M1', 'pass'],
  ['m1-private-interop', 'M1', 'pass'],
  ['m1-private-explore', 'M1', 'pass'],
  ['m1-interop-root-stub', 'M1', 'pass'],
  ['m1-arch-nested-type', 'M1', 'pass'],
  ['m1-arch-nested-service', 'M1', 'pass'],
  ['m2-table-ownership', 'M2', 'fail'],
  ['m3-todo-proof', 'M3', 'fail'],
  ['m4-currency-money', 'M4', 'gap'],
  ['m4-narrow-capabilities', 'M4', 'fail'],
  ['m5-module-cards', 'M5', 'fail'],
]

const observation = (id, milestone, expected, pass, diagnostic = 'test diagnostic', gap = null) => ({
  id, milestone, expected, pass, diagnostic, description: id, gap,
})

const fakeCase = result => ({
  id: result.id,
  milestone: result.milestone,
  expected: result.expected,
  description: result.id,
  observation: result,
})

function sink() {
  let text = ''
  return { write(chunk) { text += chunk }, read() { return text } }
}

async function runInjectedCases(definitions, resultFor) {
  assert.ok(definitions.length > 0)
  const runCase = definition => definition.execute({
    dir: '/tmp/cork-conformance-injected',
    writeFiles() {},
    runCork() { return resultFor(definition) },
    runGit() { return normalizeProcessResult({ status: 0, stdout: 'deadbeef' }) },
  })
  const stdout = sink(), stderr = sink()
  const status = await main(['--json'], { cases: definitions, runCase, stdout, stderr, baseline })
  assert.equal(stderr.read(), '')
  return { status, report: JSON.parse(stdout.read()) }
}

function runInjectedExpectedFailures(message) {
  return runInjectedCases(cases.filter(entry => entry.expected === 'fail'),
    () => normalizeProcessResult({ status: 1, stderr: message }))
}

function checkResult(definition, { status = definition.exitCode, ok = status === 0, stderr = '', warnings } = {}) {
  const diagnostics = (definition.diagnosticCodes ?? []).map(code => ({ code, message: 'declared rejection' }))
  const stdout = JSON.stringify({ command: 'check', ok, status, diagnostics, warnings })
  return normalizeProcessResult({ status, stdout, stderr })
}

test('baseline metadata pins preview.3 and records parked preview.4', () => {
  assert.equal(baseline.schema, 'cork.conformance.baseline/1')
  assert.equal(baseline.architectureOwner, 'CSTMR-AI maintainers')
  assert.equal(baseline.baseline.version, '0.1.0-preview.3')
  assert.equal(baseline.baseline.commit, '223fb7614328e1ce99e6d8a29f020f234e606652')
  assert.equal(baseline.parked.version, '0.1.0-preview.4')
  assert.equal(baseline.parked.commit, '2c3b68b')
})

test('case catalog covers every M0 guarantee, missing guarantee and known gap', () => {
  assert.deepEqual(cases.map(({ id, milestone, expected }) => [id, milestone, expected]), expectedCases)
  assert.deepEqual([...new Set(cases.map(entry => entry.milestone))].sort(), ['M0', 'M1', 'M2', 'M3', 'M4', 'M5'])
  for (const entry of cases) {
    assert.equal(typeof entry.description, 'string')
    assert.ok(entry.description.length > 0)
    assert.equal(typeof entry.execute, 'function', entry.id)
    if (entry.expected === 'fail') {
      assert.equal(typeof entry.exitCode, 'number', entry.id + ' declares an exit code')
      if (entry.exitCode === 0) {
        assert.ok(Array.isArray(entry.warningCodes), entry.id + ' declares warning codes')
        assert.ok(entry.warningCodes.length > 0, entry.id + ' declares at least one warning code')
        assert.ok(entry.warningCodes.every(code => typeof code === 'string' && code.length > 0), entry.id)
      } else {
        assert.ok(Array.isArray(entry.diagnosticCodes), entry.id + ' declares diagnostic codes')
        assert.ok(entry.diagnosticCodes.length > 0, entry.id + ' declares at least one diagnostic code')
        assert.ok(entry.diagnosticCodes.every(code => typeof code === 'string' && code.length > 0), entry.id)
      }
    }
    if (entry.expected === 'gap') {
      assert.equal(typeof entry.gap, 'string', entry.id)
      assert.ok(entry.gap.length > 0, entry.id)
    }
  }
})

test('report schema distinguishes regressions from expected missing guarantees', () => {
  const passing = evaluate([
    observation('flat-import-cycle', 'M0', 'pass', true, 'import cycle rejected'),
    observation('m1-nested-modules', 'M1', 'fail', false, 'nested modules are not supported'),
  ], { baseline })
  assert.equal(passing.schema, REPORT_SCHEMA)
  assert.equal(passing.schema, 'cork.conformance/2')
  assert.equal(passing.ok, true)
  assert.equal(passing.expectationsMet, true)
  assert.equal(passing.exitCode, 0)
  assert.deepEqual(passing.summary, {
    total: 2,
    passed: 1,
    failed: 1,
    expectedPass: 1,
    expectedFail: 1,
    expectedGap: 0,
    regressions: 0,
    missingGuarantees: 1,
    knownGaps: 0,
    unexpectedPasses: 0,
    runnerErrors: 0,
  })
  assert.deepEqual(Object.keys(passing.cases[0]).sort(), [
    'actual', 'description', 'diagnostic', 'expectationMet', 'expected', 'expectedStatus', 'gap', 'id',
    'kind', 'milestone', 'ok', 'status',
  ])
  assert.equal(passing.cases[0].status, 'PASS')
  assert.equal(passing.cases[0].actual, 'pass')
  assert.equal(passing.cases[0].expectationMet, true)
  assert.equal(passing.cases[0].kind, 'guarantee')
  assert.equal(passing.cases[0].gap, null)
  assert.equal(passing.cases[1].status, 'FAIL')
  assert.equal(passing.cases[1].expectedStatus, 'FAIL')
  assert.equal(passing.cases[1].expectationMet, true)
  assert.equal(passing.cases[1].kind, 'missing-guarantee')

  const regression = evaluate([
    observation('flat-import-cycle', 'M0', 'pass', false, 'cycle was accepted'),
  ], { baseline })
  assert.equal(regression.ok, false)
  assert.equal(regression.exitCode, 1)
  assert.equal(regression.summary.regressions, 1)
  assert.equal(regression.cases[0].kind, 'regression')
  assert.equal(regression.cases[0].status, 'FAIL')
  assert.equal(regression.cases[0].expectationMet, false)
})

test('strict mode fails for expected missing guarantees until every case passes', () => {
  const missing = [observation('m1-nested-modules', 'M1', 'fail', false, 'not implemented')]
  const defaultReport = evaluate(missing, { baseline })
  const strictReport = evaluate(missing, { baseline, strict: true })
  assert.equal(defaultReport.exitCode, 0)
  assert.equal(strictReport.exitCode, 1)
  assert.equal(strictReport.strict, true)
  assert.equal(strictReport.mode, 'strict')
  assert.equal(strictReport.ok, false)
  assert.equal(strictReport.expectationsMet, true)

  const allPass = evaluate([
    observation('flat-import-cycle', 'M0', 'pass', true),
    observation('m1-nested-modules', 'M1', 'pass', true),
  ], { baseline, strict: true })
  assert.equal(allPass.exitCode, 0)
  assert.equal(allPass.ok, true)
})

test('a known gap records an accepted limitation scheduled for its milestone', () => {
  const report = evaluate([
    observation('m4-currency-money', 'M4', 'gap', true,
      'plain Money addition accepted with no currency distinction',
      'Plain Money cannot distinguish currencies'),
  ], { baseline })
  assert.equal(report.ok, true)
  assert.equal(report.exitCode, 0)
  assert.equal(report.expectationsMet, true)
  assert.equal(report.summary.expectedGap, 1)
  assert.equal(report.summary.knownGaps, 1)
  assert.equal(report.summary.missingGuarantees, 0)
  assert.equal(report.cases[0].kind, 'known-gap')
  assert.equal(report.cases[0].expectedStatus, 'GAP')
  assert.equal(report.cases[0].status, 'PASS')
  assert.equal(report.cases[0].gap, 'Plain Money cannot distinguish currencies')
  const text = formatReport(report)
  assert.match(text, /Known gaps/)
  assert.match(text, /known gap scheduled for M4/)
  assert.match(text, /Plain Money cannot distinguish currencies/)

  const strictReport = evaluate([
    observation('m4-currency-money', 'M4', 'gap', true,
      'plain Money addition accepted with no currency distinction',
      'Plain Money cannot distinguish currencies'),
  ], { baseline, strict: true })
  assert.equal(strictReport.exitCode, 1)
  assert.equal(strictReport.ok, false)
  assert.match(formatReport(strictReport), /known gaps are still open/)

  const regressed = evaluate([
    observation('m4-currency-money', 'M4', 'gap', false,
      'plain Money addition was rejected',
      'Plain Money cannot distinguish currencies'),
  ], { baseline })
  assert.equal(regressed.ok, false)
  assert.equal(regressed.exitCode, 1)
  assert.equal(regressed.summary.regressions, 1)
  assert.equal(regressed.cases[0].kind, 'regression')
})

test('an expected failure that starts passing requires explicit promotion', () => {
  const report = evaluate([
    observation('m1-nested-modules', 'M1', 'fail', true, 'nested modules now check'),
  ], { baseline })
  assert.equal(report.ok, false)
  assert.equal(report.exitCode, 1)
  assert.equal(report.expectationsMet, false)
  assert.equal(report.summary.unexpectedPasses, 1)
  assert.equal(report.cases[0].kind, 'unexpected-pass')
  assert.equal(report.notices.length, 1)
  assert.match(report.notices[0], /m1-nested-modules/)
  assert.match(report.notices[0], /promote/i)
})

test('--json emits a structured report and --strict changes the exit code', async () => {
  const fakeCases = [
    fakeCase(observation('flat-import-cycle', 'M0', 'pass', true, 'import cycle rejected')),
    fakeCase(observation('m1-nested-modules', 'M1', 'fail', false, 'not implemented')),
  ]
  const runCase = async definition => definition.observation
  const stdout = sink(), stderr = sink()
  const jsonStatus = await main(['--json'], { cases: fakeCases, runCase, stdout, stderr, baseline })
  assert.equal(jsonStatus, 0)
  assert.equal(stderr.read(), '')
  const report = JSON.parse(stdout.read())
  assert.equal(report.schema, REPORT_SCHEMA)
  assert.equal(report.exitCode, 0)
  assert.equal(report.cases.length, 2)

  const strictOut = sink(), strictErr = sink()
  const strictStatus = await main(['--strict'], { cases: fakeCases, runCase, stdout: strictOut, stderr: strictErr, baseline })
  assert.equal(strictStatus, 1)
  assert.equal(strictErr.read(), '')
  assert.match(strictOut.read(), /actual: FAIL/)
  assert.match(strictOut.read(), /Missing guarantees/)

  const jsonStrictOut = sink()
  const jsonStrictStatus = await main(['--strict', '--json'], {
    cases: fakeCases, runCase, stdout: jsonStrictOut, stderr: sink(), baseline,
  })
  assert.equal(jsonStrictStatus, 1)
  assert.equal(JSON.parse(jsonStrictOut.read()).ok, false)
})

test('human summary lists every case with milestone, status, expectation and reason', async () => {
  const fakeCases = [
    fakeCase(observation('flat-import-cycle', 'M0', 'pass', true, 'import cycle A -> B -> A')),
    fakeCase(observation('m1-nested-modules', 'M1', 'fail', false, 'unexpected module syntax')),
  ]
  const stdout = sink(), stderr = sink()
  const status = await main([], {
    cases: fakeCases, runCase: async definition => definition.observation, stdout, stderr, baseline,
  })
  assert.equal(status, 0)
  assert.equal(stderr.read(), '')
  const text = stdout.read()
  for (const value of ['flat-import-cycle', 'm1-nested-modules', '[M0]', '[M1]',
    'expected: PASS', 'expected: FAIL', 'actual: PASS', 'actual: FAIL',
    'import cycle A -> B -> A', 'unexpected module syntax', 'Missing guarantees', 'failing case']) {
    assert.match(text, new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  }
})

test('human output prints a promotion notice and rejects unknown options', async () => {
  const promotion = evaluate([
    observation('m1-nested-modules', 'M1', 'fail', true, 'nested modules now check'),
  ], { baseline })
  const text = formatReport(promotion)
  assert.match(text, /NOTICE/)
  assert.match(text, /m1-nested-modules/)
  assert.match(text, /promote/i)
  assert.deepEqual(parseArgs(['--json', '--strict']), { json: true, strict: true, help: false })
  assert.throws(() => parseArgs(['--unknown']), /unknown option/)
  const stderr = sink()
  assert.equal(await main(['--unknown'], { stdout: sink(), stderr, baseline }), 2)
  assert.match(stderr.read(), /unknown option/)
})

test('cleanEnv removes git repository variables and feedback session state', () => {
  const env = cleanEnv({
    GIT_DIR: '/caller/repo/.git',
    GIT_WORK_TREE: '/caller/repo',
    GIT_INDEX_FILE: '/caller/repo/.git/index',
    CORK_FEEDBACK_SESSION: 'session',
    HOME: '/home/tester',
  })
  assert.equal(env.GIT_DIR, undefined)
  assert.equal(env.GIT_WORK_TREE, undefined)
  assert.equal(env.GIT_INDEX_FILE, undefined)
  assert.equal(env.CORK_FEEDBACK_SESSION, undefined)
  assert.equal(env.HOME, '/home/tester')
})

test('expected-fail cases reject an injected TypeError crash as a runner error', async () => {
  const message = 'TypeError: Cannot read properties of undefined'
  const { status, report } = await runInjectedExpectedFailures(message)
  assert.equal(status, 1)
  assert.equal(report.ok, false)
  assert.equal(report.exitCode, 1)
  assert.equal(report.summary.runnerErrors, report.summary.expectedFail)
  assert.equal(report.summary.missingGuarantees, 0)
  for (const item of report.cases) {
    assert.equal(item.kind, 'runner-error')
    assert.match(item.diagnostic, /TypeError|failed without a structured diagnostic/)
  }
})

test('expected-fail cases reject an injected "unexpected argument type" TypeError as a runner error', async () => {
  const message = 'TypeError: Unexpected argument type'
  const { status, report } = await runInjectedExpectedFailures(message)
  assert.equal(status, 1)
  assert.equal(report.ok, false)
  assert.equal(report.exitCode, 1)
  assert.equal(report.summary.runnerErrors, report.summary.expectedFail)
  assert.equal(report.summary.missingGuarantees, 0)
  for (const item of report.cases) {
    assert.equal(item.kind, 'runner-error')
    assert.ok(item.diagnostic.includes(message), item.id + ' diagnostic includes the injected TypeError')
  }
})

test('expected-fail cases reject an injected "cannot read private member" TypeError as a runner error', async () => {
  const message = 'TypeError: Cannot read private member #x from an object whose class did not declare it'
  const { status, report } = await runInjectedExpectedFailures(message)
  assert.equal(status, 1)
  assert.equal(report.ok, false)
  assert.equal(report.exitCode, 1)
  assert.equal(report.summary.runnerErrors, report.summary.expectedFail)
  assert.equal(report.summary.missingGuarantees, 0)
  for (const item of report.cases) {
    assert.equal(item.kind, 'runner-error')
    assert.ok(item.diagnostic.includes(message), item.id + ' diagnostic includes the injected TypeError')
  }
})

test('expected-fail cases with a declared stdout diagnostic reject a stderr TypeError as a runner error', async () => {
  const message = 'TypeError: Unexpected argument type'
  const exitOneCases = cases.filter(entry => entry.expected === 'fail' && entry.exitCode === 1)
  const { status, report } = await runInjectedCases(exitOneCases, entry => checkResult(entry, { stderr: message }))
  assert.equal(status, 1)
  assert.equal(report.ok, false)
  assert.equal(report.exitCode, 1)
  assert.equal(report.summary.runnerErrors, report.summary.expectedFail)
  assert.equal(report.summary.missingGuarantees, 0)
  for (const item of report.cases) {
    assert.equal(item.kind, 'runner-error')
    assert.ok(item.diagnostic.includes(message), item.id + ' diagnostic includes the injected TypeError')
  }
})

const nested = cases.find(entry => entry.id === 'm1-nested-modules')
const catchall = cases.find(entry => entry.id === 'm1-catchall-warning')

for (const [label, definition, resultFor] of [
  ['a thrown string on stderr', nested, entry => {
    const stdout = checkResult(entry).stdout
    return runProcess(process.execPath, ['-e', 'console.log(process.argv[1]); throw "compiler crashed"', stdout], process.cwd())
  }],
  ['stack frames without line numbers', nested, entry => checkResult(entry, {
    stderr: '    at compile (compiler.mjs)\n    at main (cli.mjs)\n',
  })],
  ['exit 0 with ok:false', nested, entry => checkResult(entry, { status: 0, ok: false })],
  ['exit 2 with ok:true', nested, entry => checkResult(entry, { status: 2, ok: true })],
  ['exit 2 with a declared exit of 1', nested, entry => checkResult(entry, { status: 2 })],
  ['a conflicting JSON status', nested, entry => ({ ...checkResult(entry, { status: 2 }), status: 1 })],
  ['a non-boolean ok value', nested, entry => checkResult(entry, { ok: null })],
  ['an undeclared diagnostic', nested, entry => checkResult({ ...entry, diagnosticCodes: ['OTHER'] })],
  ['trailing output after the result', nested, entry => {
    const result = checkResult(entry)
    return { ...result, stdout: result.stdout + '\nextra output' }
  }],
  ['exit 1 with ok:true', nested, entry => checkResult(entry, { ok: true })],
  ['exit 0 without a warning expectation', { ...cases.find(entry => entry.id === 'm2-table-ownership'), expected: 'fail' }, entry => checkResult(entry, { status: 0 })],
  ['whitespace on stderr for a warning case', catchall, entry => checkResult(entry, { stderr: ' \n' })],
  ['stderr alongside the declared warning', catchall, entry => checkResult(entry, {
    warnings: [{ code: 'CATCHALL_WARNING' }], stderr: 'extra output',
  })],
  ['ok:false for a warning case', catchall, entry => checkResult(entry, { ok: false })],
]) {
  test('runner error for ' + label, async () => {
    const result = resultFor(definition)
    const { status, report } = await runInjectedCases([definition], () => result)
    if (label === 'exit 0 without a warning expectation') {
      assert.equal(report.cases[0].kind, 'unexpected-pass')
      assert.equal(status, 1)
      assert.equal(report.summary.unexpectedPasses, 1)
      assert.equal(report.summary.runnerErrors, 0)
      assert.equal(report.summary.missingGuarantees, 0)
      return
    }
    assert.equal(report.cases[0].kind, 'runner-error')
    assert.equal(status, 1)
    assert.equal(report.exitCode, 1)
    assert.equal(report.summary.runnerErrors, 1)
    assert.equal(report.summary.missingGuarantees, 0)
    assert.equal(report.summary.unexpectedPasses, 0)
  })
}

test('M0 preserves the location already present in a structured diagnostic', async () => {
  const cycle = cases.find(entry => entry.id === 'flat-import-cycle')
  const message = 'A.crk:import cycle A -> B -> A'
  const diagnostics = [{ file: 'A.crk', code: 'COMMAND_ERROR', message }]
  const stdout = JSON.stringify({ command: 'check', ok: false, status: 1, diagnostics })
  const { status, report } = await runInjectedCases([cycle], () => normalizeProcessResult({ status: 1, stdout }))
  assert.equal(status, 0)
  assert.equal(report.cases[0].diagnostic, message)
})

test('M0 guarantees and the known gap also require empty compiler stderr', async () => {
  const definitions = cases.filter(entry => entry.expected !== 'fail')
  const { status, report } = await runInjectedCases(definitions, entry =>
    checkResult(entry, { status: entry.expected === 'gap' ? 0 : 1, stderr: 'extra output' }))
  assert.equal(status, 1)
  assert.equal(report.summary.runnerErrors, definitions.length)
})

test('a clean rejection with the declared code is a missing guarantee', async () => {
  const { status, report } = await runInjectedCases([cases.find(entry => entry.id === 'm2-table-ownership')], checkResult)
  assert.equal(status, 0)
  assert.equal(report.cases[0].kind, 'missing-guarantee')
})

test('m1-catchall-warning without the declared warning is a missing guarantee', async () => {
  const catchall = { ...cases.find(entry => entry.id === 'm1-catchall-warning'), expected: 'fail' }
  assert.equal(catchall.expected, 'fail')
  assert.equal(catchall.exitCode, 0)
  assert.deepEqual(catchall.warningCodes, ['CATCHALL_WARNING'])
  const { status, report } = await runInjectedCases([catchall], entry => checkResult(entry, {
    warnings: [{ code: 'OTHER', message: 'CATCHALL_WARNING' }],
  }))
  assert.equal(status, 0)
  assert.equal(report.ok, true)
  assert.equal(report.exitCode, 0)
  assert.equal(report.summary.missingGuarantees, 1)
  assert.equal(report.summary.runnerErrors, 0)
  assert.equal(report.cases[0].kind, 'missing-guarantee')
  assert.match(report.cases[0].diagnostic, /did not emit the declared warning code/)
})

test('exit 0 without declared warning codes is a runner error', async () => {
  const catchall = { ...cases.find(entry => entry.id === 'm1-catchall-warning'), expected: 'fail' }
  const withoutWarningCodes = { ...catchall, id: 'exit-0-without-warning-codes', warningCodes: undefined }
  const { status, report } = await runInjectedCases([withoutWarningCodes], checkResult)
  assert.equal(status, 1)
  assert.equal(report.ok, false)
  assert.equal(report.exitCode, 1)
  assert.equal(report.summary.missingGuarantees, 0)
  assert.equal(report.summary.runnerErrors, 1)
  assert.equal(report.cases[0].kind, 'runner-error')
  assert.match(report.cases[0].diagnostic, /without a declared warning code/)
})

test('exit 0 with the declared warning present is an unexpected pass', async () => {
  const catchall = { ...cases.find(entry => entry.id === 'm1-catchall-warning'), expected: 'fail' }
  assert.equal(catchall.expected, 'fail')
  assert.equal(catchall.exitCode, 0)
  assert.deepEqual(catchall.warningCodes, ['CATCHALL_WARNING'])
  const { status, report } = await runInjectedCases([catchall], entry => checkResult(entry, {
    warnings: [{ code: 'CATCHALL_WARNING', message: 'catch-all module' }],
  }))
  assert.equal(status, 1)
  assert.equal(report.ok, false)
  assert.equal(report.exitCode, 1)
  assert.equal(report.summary.unexpectedPasses, 1)
  assert.equal(report.summary.runnerErrors, 0)
  assert.equal(report.cases[0].kind, 'unexpected-pass')
  assert.match(report.notices[0], /promote/i)
})

test('signal termination and null exit status are runner errors with non-zero suite exit', async () => {
  const processCases = [
    {
      id: 'signal-termination',
      milestone: 'M0',
      expected: 'fail',
      description: 'A signaled process must not count as an expected missing guarantee.',
      execute(ctx) {
        runProcess(process.execPath, ['-e', 'process.kill(process.pid, "SIGTERM")'], ctx.dir, 'child')
        return { pass: false, diagnostic: 'signaled process was not reported as a runner error' }
      },
    },
    {
      id: 'null-status',
      milestone: 'M0',
      expected: 'fail',
      description: 'A null exit status must not be coerced to exit code 1.',
      execute() {
        normalizeProcessResult(
          { status: null, signal: null, stdout: '', stderr: '', error: null },
          'child',
        )
        return { pass: false, diagnostic: 'null status was not reported as a runner error' }
      },
    },
  ]
  const stdout = sink(), stderr = sink()
  const status = await main(['--json'], { cases: processCases, stdout, stderr, baseline })
  assert.equal(status, 1)
  assert.equal(stderr.read(), '')
  const report = JSON.parse(stdout.read())
  assert.equal(report.ok, false)
  assert.equal(report.exitCode, 1)
  assert.equal(report.summary.runnerErrors, 2)
  const byId = Object.fromEntries(report.cases.map(item => [item.id, item]))
  assert.equal(byId['signal-termination'].kind, 'runner-error')
  assert.match(byId['signal-termination'].diagnostic, /signal SIGTERM/i)
  assert.equal(byId['null-status'].kind, 'runner-error')
  assert.match(byId['null-status'].diagnostic, /null status/i)
})
