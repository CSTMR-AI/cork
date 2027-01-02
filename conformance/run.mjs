import { spawnSync } from 'node:child_process'
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { baseline as pinnedBaseline, cases as defaultCases } from './cases.mjs'

export const REPORT_SCHEMA = 'cork.conformance/3'
const corkPath = fileURLToPath(new URL('../lang/cork', import.meta.url))
const helpText = `Usage: node conformance/run.mjs [--json] [--strict]

  --json    Print the structured conformance report.
  --strict  Also fail while pending cases or known gaps remain.`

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
  // A nested test runner would otherwise report to this one and run nothing.
  delete env.NODE_TEST_CONTEXT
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
    // Report selected behavioural tests in the shape of a compiler command.
    // A run that selects no tests is a failure, never an empty pass.
    runTests(file, name) {
      const path = fileURLToPath(new URL('../' + file, import.meta.url))
      const { status, stdout, stderr } = runProcess(process.execPath, ['--test', '--test-isolation=none',
        '--test-reporter=tap', '--test-name-pattern=^' + name, path], root, 'tests')
      const count = field => Number(stdout.match(new RegExp('^# ' + field + ' (\\d+)$', 'm'))?.[1] ?? 0)
      const ok = status === 0 && count('pass') > 0 && count('skipped') === 0
      const failed = [...stdout.matchAll(/^not ok \d+ - (.*)$/gm)].map(([, message]) => ({ code: 'TEST_FAILED', message }))
      const code = ok ? 0 : 1
      const diagnostics = ok || failed.length ? failed : [{ code: 'NO_TESTS', message: 'no tests ran for ' + name }]
      return { status: code, stderr, stdout: JSON.stringify({ status: code, ok, command: 'test', diagnostics }) }
    },
    runNode(file) {
      return runProcess(process.execPath, [file], root, 'node')
    },
    runGit(args, options = {}) {
      return runProcess('git', args, options.cwd ?? root, 'git')
    },
  }
}

function normalizeDiagnostic(text, dir) {
  const value = (dir ? text.replaceAll(dir, '<workspace>') : text)
    .replace(/\x1b\[[0-9;]*m/g, '')
    .replaceAll('\r\n', '\n')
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
    const result = await definition.execute(createContext(dir))
    return { ...result, dir }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function compilerOutcome({ status, stdout, stderr, dir }, expected) {
  let report
  try {
    report = JSON.parse(stdout)
  } catch {
    throw new Error('expected a single JSON result on stdout: ' + (stderr || stdout))
  }
  if (report?.status !== status) throw new Error('JSON status differs from process exit ' + status)
  const { ok, command, diagnostics, warnings = [] } = report
  if (!Array.isArray(diagnostics) || !Array.isArray(warnings))
    throw new Error('expected diagnostic and warning arrays')

  // The CLI can emit warnings separately. Preserve every code in source order.
  const diagnosticCodes = diagnostics.map(issue => issue.code)
  for (const warning of warnings)
    diagnosticCodes.push(typeof warning === 'string' ? warning : warning.code)

  const actual = { exitCode: status, ok, diagnosticCodes, command, stderr }
  for (const key of ['cards', 'revision'])
    if (Object.hasOwn(expected, key)) actual[key] = report[key]
  if (Object.hasOwn(expected, 'diagnosticMessages'))
    actual.diagnosticMessages = diagnostics.map(issue => issue.message)

  const messages = diagnostics.map(issue => {
    const where = [issue.file, issue.line, issue.column].filter(value => value != null).join(':')
    const message = String(issue.message ?? '')
    return where && !message.startsWith(where + ':') ? where + ': ' + message : message
  })
  return {
    actual,
    diagnostic: normalizeDiagnostic(messages.join(' | '), dir),
  }
}

export async function runConformance({ cases = defaultCases, runCase = executeCase } = {}) {
  const observations = []
  for (const definition of cases) {
    const { id, milestone, description, expected, pending = false, gap = null } = definition
    const entry = { id, milestone, description, expected, pending, gap }
    try {
      const result = await runCase(definition)
      observations.push({ ...entry, ...compilerOutcome(result, expected) })
    } catch (error) {
      observations.push({
        ...entry, actual: null, runnerError: true,
        diagnostic: 'runner error: ' + (error?.message ?? String(error)),
      })
    }
  }
  return observations
}

export function evaluate(observations, { strict = false, baseline = pinnedBaseline } = {}) {
  const cases = observations.map(item => {
    const ok = !item.runnerError && isDeepStrictEqual(item.actual, item.expected)
    const status = item.pending
      ? (ok ? 'PENDING' : 'PENDING-CHANGED')
      : (ok ? 'PASS' : 'FAIL')
    return { ...item, ok, status }
  })
  const passed = cases.filter(item => item.status === 'PASS').length
  const failed = cases.filter(item => !item.ok).length
  const pending = cases.filter(item => item.pending).length
  const knownGaps = cases.filter(item => item.gap).length
  const runnerErrors = cases.filter(item => item.runnerError).length
  const expectationsMet = failed === 0
  const ok = expectationsMet && (!strict || (pending === 0 && knownGaps === 0))
  return {
    schema: REPORT_SCHEMA,
    baseline,
    mode: strict ? 'strict' : 'default',
    strict,
    ok,
    expectationsMet,
    exitCode: ok ? 0 : 1,
    summary: { total: cases.length, passed, failed, pending, knownGaps, runnerErrors },
    cases,
  }
}

export function formatReport(report) {
  const { baseline, summary } = report
  const lines = [
    `Cork architecture conformance - baseline ${baseline.baseline.version} (${baseline.baseline.commit})`,
    `Parked preview.4 (${baseline.parked.commit}) - architecture owner: ${baseline.architectureOwner}`,
    `Mode: ${report.mode}`,
    '',
  ]
  for (const item of report.cases) {
    const label = item.status === 'PENDING' ? 'PENDING (pin matched)' : item.status
    lines.push(`${label} [${item.milestone}] ${item.id} - ${item.diagnostic}`)
    if (!item.ok) {
      lines.push('  expected: ' + JSON.stringify(item.expected))
      lines.push('  actual:   ' + JSON.stringify(item.actual))
    }
  }
  if (summary.pending) {
    lines.push('', 'Pending guarantees:')
    for (const item of report.cases.filter(item => item.pending))
      lines.push(`- [${item.milestone}] ${item.id}: ${item.description}`)
  }
  if (summary.knownGaps) {
    lines.push('', 'Known gaps:')
    for (const item of report.cases.filter(item => item.gap))
      lines.push(`- [${item.milestone}] ${item.id}: ${item.gap}`)
  }
  lines.push('',
    `Summary: ${summary.total} cases - ${summary.passed} passed - ${summary.failed} failed - ` +
    `${summary.pending} pending - ${summary.knownGaps} known gap(s)`)
  if (!report.expectationsMet) lines.push('Result: FAILED')
  else if (!report.ok) lines.push('Result: FAILED (--strict): pending cases or known gaps remain')
  else lines.push('Result: OK - all outcomes match their pins')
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
