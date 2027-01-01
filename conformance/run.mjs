import { spawnSync } from 'node:child_process'
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { baseline as pinnedBaseline, cases as defaultCases } from './cases.mjs'

export const REPORT_SCHEMA = 'cork.conformance/2'
const corkPath = fileURLToPath(new URL('../lang/cork', import.meta.url))
const helpText = `Usage: node conformance/run.mjs [--json] [--strict]

  --json    Print the structured conformance report.
  --strict  Exit non-zero while any case still fails.`

export function parseArgs(argv) {
  const options = { json: false, strict: false, help: false }
  for (const arg of argv) {
    if (arg === '--json') options.json = true
    else if (arg === '--strict') options.strict = true
    else if (arg === '--help' || arg === '-h') options.help = true
    else throw new Error('unknown option ' + arg)
  }
  return options
}

export function cleanEnv(source = process.env) {
  const env = { ...source }
  delete env.CORK_FEEDBACK_SESSION
  for (const key of Object.keys(env)) {
    if (key.startsWith('GIT_')) delete env[key]
  }
  return env
}

export function normalizeProcessResult(result, label = 'process') {
  if (result.error) throw new Error('cannot run ' + label + ': ' + result.error.message)
  if (result.signal != null) throw new Error(label + ' terminated by signal ' + result.signal)
  if (result.status === null) throw new Error(label + ' exited with null status')
  const stdout = result.stdout ?? ''
  const stderr = result.stderr ?? ''
  return {
    status: result.status,
    signal: result.signal ?? null,
    stdout,
    stderr,
    output: [stdout, stderr].filter(Boolean).join('\n').trim(),
    error: null,
  }
}

export function runProcess(command, args, cwd, label = command) {
  const captureDir = mkdtempSync(join(tmpdir(), 'cork-process-'))
  const stdoutPath = join(captureDir, 'stdout')
  const stderrPath = join(captureDir, 'stderr')
  const stdoutFd = openSync(stdoutPath, 'w')
  const stderrFd = openSync(stderrPath, 'w')
  let result
  try {
    result = spawnSync(command, args, {
      cwd,
      env: cleanEnv(),
      timeout: 60000,
      stdio: ['ignore', stdoutFd, stderrFd],
    })
  } finally {
    closeSync(stdoutFd)
    closeSync(stderrFd)
  }
  const stdout = readFileSync(stdoutPath, 'utf8')
  const stderr = readFileSync(stderrPath, 'utf8')
  rmSync(captureDir, { recursive: true, force: true })
  return normalizeProcessResult({ ...result, stdout, stderr }, label)
}

function createContext(dir) {
  const root = resolve(dir)
  return {
    dir,
    writeFiles(files) {
      for (const [relative, text] of Object.entries(files)) {
        const path = resolve(root, relative)
        if (path !== root && !path.startsWith(root + sep)) throw new Error('workspace path escapes temporary directory: ' + relative)
        mkdirSync(dirname(path), { recursive: true })
        writeFileSync(path, text)
      }
    },
    runCork(args, options = {}) {
      return runProcess(process.execPath, [corkPath, ...args], options.cwd ?? root, 'cork')
    },
    runGit(args, options = {}) {
      return runProcess('git', args, options.cwd ?? root, 'git')
    },
  }
}

function normalizeDiagnostic(text, dir) {
  const value = String(text ?? '')
    .replace(/\x1b\[[0-9;]*m/g, '')
    .replaceAll('\r\n', '\n')
    .replaceAll(dir, '<workspace>')
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .join(' | ')
  return value.length > 220 ? value.slice(0, 217) + '...' : value || 'no diagnostic'
}

export async function executeCase(definition, options = {}) {
  const workspaceRoot = options.workspaceRoot ?? tmpdir()
  const dir = mkdtempSync(join(workspaceRoot, 'cork-conformance-'))
  try {
    const observation = await definition.execute(createContext(dir))
    if (!observation || typeof observation.pass !== 'boolean')
      throw new Error('case ' + definition.id + ' did not return a boolean pass result')
    return { pass: observation.pass, diagnostic: normalizeDiagnostic(observation.diagnostic, dir) }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

export async function runConformance({ cases = defaultCases, runCase = executeCase } = {}) {
  const observations = []
  for (const definition of cases) {
    try {
      const observation = await runCase(definition)
      if (!observation || typeof observation.pass !== 'boolean')
        throw new Error('case ' + definition.id + ' did not return a boolean pass result')
      observations.push({
        id: definition.id,
        milestone: definition.milestone,
        expected: definition.expected,
        description: definition.description,
        gap: definition.gap ?? null,
        pass: observation.pass,
        diagnostic: observation.diagnostic ?? 'no diagnostic',
      })
    } catch (error) {
      observations.push({
        id: definition.id,
        milestone: definition.milestone,
        expected: definition.expected,
        description: definition.description,
        gap: definition.gap ?? null,
        pass: false,
        diagnostic: 'runner error: ' + (error?.message ?? String(error)),
        runnerError: true,
      })
    }
  }
  return observations
}

export function evaluate(observations, { strict = false, baseline = pinnedBaseline } = {}) {
  const cases = observations.map(item => {
    if (!['pass', 'fail', 'gap'].includes(item.expected)) throw new Error('invalid expected status for ' + item.id)
    const actual = item.pass ? 'pass' : 'fail'
    let kind, expectationMet
    if (item.runnerError) {
      kind = 'runner-error'
      expectationMet = false
    } else if (item.expected === 'pass') {
      expectationMet = actual === 'pass'
      kind = expectationMet ? 'guarantee' : 'regression'
    } else if (item.expected === 'fail') {
      expectationMet = actual === 'fail'
      kind = expectationMet ? 'missing-guarantee' : 'unexpected-pass'
    } else {
      expectationMet = actual === 'pass'
      kind = expectationMet ? 'known-gap' : 'regression'
    }
    return {
      id: item.id,
      milestone: item.milestone,
      description: item.description ?? item.id,
      expected: item.expected,
      expectedStatus: item.expected.toUpperCase(),
      actual,
      status: actual.toUpperCase(),
      expectationMet,
      ok: expectationMet,
      kind,
      gap: item.gap ?? null,
      diagnostic: item.diagnostic ?? 'no diagnostic',
    }
  })
  const regressions = cases.filter(item => item.kind === 'regression').length
  const missingGuarantees = cases.filter(item => item.kind === 'missing-guarantee').length
  const knownGaps = cases.filter(item => item.kind === 'known-gap').length
  const unexpectedPasses = cases.filter(item => item.kind === 'unexpected-pass').length
  const runnerErrors = cases.filter(item => item.kind === 'runner-error').length
  const passed = cases.filter(item => item.actual === 'pass').length
  const failed = cases.length - passed
  const expectationsMet = regressions === 0 && unexpectedPasses === 0 && runnerErrors === 0
  const notices = cases.filter(item => item.kind === 'unexpected-pass').map(item =>
    `Expected FAIL case ${item.id} (${item.milestone}) now passes; promote its conformance expectation explicitly.`)
  const ok = expectationsMet && (!strict || (failed === 0 && knownGaps === 0))
  return {
    schema: REPORT_SCHEMA,
    baseline,
    mode: strict ? 'strict' : 'default',
    strict,
    ok,
    expectationsMet,
    exitCode: ok ? 0 : 1,
    summary: {
      total: cases.length,
      passed,
      failed,
      expectedPass: cases.filter(item => item.expected === 'pass').length,
      expectedFail: cases.filter(item => item.expected === 'fail').length,
      expectedGap: cases.filter(item => item.expected === 'gap').length,
      regressions,
      missingGuarantees,
      knownGaps,
      unexpectedPasses,
      runnerErrors,
    },
    notices,
    cases,
  }
}

export function formatReport(report) {
  const baseline = report.baseline
  const lines = [
    `Cork architecture conformance - baseline ${baseline.baseline.version} (${baseline.baseline.commit})`,
    `Parked preview.4 (${baseline.parked.commit}) - architecture owner: ${baseline.architectureOwner}`,
    `Mode: ${report.mode}`,
    '',
  ]
  for (const item of report.cases) {
    lines.push(`${item.status.padEnd(4)} [${item.milestone}] ${item.id} - expected: ${item.expectedStatus}, actual: ${item.status} - ${item.diagnostic}`)
  }
  const missing = report.cases.filter(item => item.kind === 'missing-guarantee')
  if (missing.length) {
    lines.push('', 'Missing guarantees (expected FAIL, currently failing):')
    for (const item of missing)
      lines.push(`- [${item.milestone}] ${item.id}: failing case - ${item.description} (${item.diagnostic})`)
  }
  const gaps = report.cases.filter(item => item.kind === 'known-gap')
  if (gaps.length) {
    lines.push('', 'Known gaps (accepted today, scheduled for a future milestone):')
    for (const item of gaps)
      lines.push(`- [${item.milestone}] ${item.id}: known gap scheduled for ${item.milestone} - ${item.gap ?? item.description} (${item.diagnostic})`)
  }
  const regressions = report.cases.filter(item => item.kind === 'regression')
  if (regressions.length) {
    lines.push('', 'Regressions (expected PASS, currently failing):')
    for (const item of regressions) lines.push(`- [${item.milestone}] ${item.id}: ${item.description} (${item.diagnostic})`)
  }
  const errors = report.cases.filter(item => item.kind === 'runner-error')
  if (errors.length) {
    lines.push('', 'Runner errors:')
    for (const item of errors) lines.push(`- [${item.milestone}] ${item.id}: ${item.diagnostic}`)
  }
  if (report.notices.length) {
    lines.push('')
    for (const notice of report.notices) lines.push('NOTICE: ' + notice)
  }
  const { summary } = report
  lines.push(
    '',
    `Summary: ${summary.total} cases - ${summary.passed} PASS - ${summary.failed} FAIL - ` +
    `${summary.regressions} regression(s) - ${summary.missingGuarantees} missing guarantee(s) - ` +
    `${summary.knownGaps} known gap(s) - ${summary.unexpectedPasses} unexpected pass(es)`,
  )
  let result
  if (!report.expectationsMet) {
    if (summary.regressions) result = 'FAILED: baseline guarantee regression'
    else if (summary.unexpectedPasses) result = 'FAILED: promote unexpected passing case expectation'
    else if (summary.runnerErrors) result = 'FAILED: runner error'
    else result = 'FAILED'
  } else if (!report.ok && report.strict) {
    result = summary.knownGaps
      ? 'FAILED (--strict): known gaps are still open'
      : 'FAILED (--strict): expected missing guarantees are still failing'
  } else if (summary.missingGuarantees || summary.knownGaps) {
    result = 'OK: baseline guarantees pass; missing guarantees and known gaps remain explicitly listed'
  } else result = 'OK: baseline guarantees pass'
  lines.push('Result: ' + result)
  return lines.join('\n')
}

export async function main(argv = process.argv.slice(2), options = {}) {
  const stdout = options.stdout ?? process.stdout
  const stderr = options.stderr ?? process.stderr
  let parsed
  try {
    parsed = parseArgs(argv)
  } catch (error) {
    stderr.write(error.message + '\n')
    return 2
  }
  if (parsed.help) {
    stdout.write(helpText + '\n')
    return 0
  }
  try {
    const observations = await runConformance({
      cases: options.cases ?? defaultCases,
      runCase: options.runCase ?? executeCase,
    })
    const report = evaluate(observations, {
      strict: parsed.strict,
      baseline: options.baseline ?? pinnedBaseline,
    })
    stdout.write((parsed.json ? JSON.stringify(report, null, 2) : formatReport(report)) + '\n')
    return report.exitCode
  } catch (error) {
    stderr.write((error?.message ?? String(error)) + '\n')
    return 2
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = await main()
