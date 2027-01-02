// Selects the conformance workflow steps affected by a pull request.
//
// A localized change runs only the suites that consume the changed paths.
// Shared configuration, lockfiles, CI, test infrastructure and paths the
// selector cannot attribute run the full suite. Merge queue, push and
// workflow_dispatch runs always select the full suite.
import { execFileSync } from 'node:child_process'
import { argv, stderr } from 'node:process'
import { pathToFileURL } from 'node:url'

export const STEPS = [
  'strict',
  'docs',
  'site',
  'package',
  'stability',
  'refund',
  'refund_typescript',
  'medusa',
]

const FULL_PREFIXES = ['.github/', 'scripts/']
const FULL_ROOTS = new Set([
  'package.json',
  'package-lock.json',
  '.gitignore',
  '.gitattributes',
  '.npmignore',
  '.editorconfig',
  '.npmrc',
  '.nvmrc',
  '.node-version',
])

const STEP = Object.fromEntries(STEPS.map(step => [step, step]))

export function classifyPath(path) {
  const file = String(path).replaceAll('\\', '/')
  if (FULL_PREFIXES.some(prefix => file.startsWith(prefix))) return 'full'
  if (FULL_ROOTS.has(file)) return 'full'
  if (file.startsWith('lang/')) return [STEP.strict, STEP.site, STEP.package, STEP.stability]
  if (file.startsWith('examples/')) return [STEP.strict, STEP.site, STEP.package]
  if (file === 'docs/prompts.md' || file === 'docs/idioms.md')
    return [STEP.strict, STEP.docs, STEP.site, STEP.package, STEP.stability]
  if (file.startsWith('docs/')) return [STEP.docs, STEP.site, STEP.package, STEP.stability]
  if (file.startsWith('site/')) return [STEP.docs, STEP.site, STEP.package, STEP.stability]
  if (file.startsWith('assets/')) return [STEP.site, STEP.package]
  if (file.startsWith('conformance/')) return [STEP.site, STEP.package]
  if (file.startsWith('evaluation/refund-slice/typescript/')) return [STEP.refund_typescript]
  if (file.startsWith('evaluation/refund-slice/')) return [STEP.refund, STEP.refund_typescript]
  if (file.startsWith('evaluation/medusa-18437/')) return [STEP.medusa]
  if (file.startsWith('evaluation/')) return 'full'
  if (!file.includes('/')) {
    if (file === 'AGENTS.md') return [STEP.package, STEP.stability]
    if (file.endsWith('.md')) return [STEP.docs, STEP.site, STEP.package]
    if (file === 'LICENSE') return [STEP.site, STEP.package]
    return 'full'
  }
  return 'full'
}

export function selectTests({ event = 'pull_request', changedPaths = [] } = {}) {
  const flags = Object.fromEntries(STEPS.map(step => [step, false]))
  let full = event !== 'pull_request'
  let reason = full ? `full suite for ${event}` : null

  if (full) {
    for (const step of STEPS) flags[step] = true
  } else if (changedPaths.length === 0) {
    full = true
    reason = 'no changed paths; full suite'
    for (const step of STEPS) flags[step] = true
  } else {
    reason = 'affected tests selected'
    for (const path of changedPaths) {
      const steps = classifyPath(path)
      if (steps === 'full') {
        full = true
        reason = `full suite: ${path} is shared configuration, CI, test infrastructure or unknown`
        break
      }
      for (const step of steps) flags[step] = true
    }
    if (full) for (const step of STEPS) flags[step] = true
  }

  return { full, reason, ...flags }
}

function changedFiles(base, head) {
  const output = execFileSync(
    'git',
    ['diff', '--name-only', '--no-renames', `${base}...${head}`],
    { encoding: 'utf8' },
  )
  return output.trim().split(/\r?\n/).filter(Boolean)
}

function parseArgs(args) {
  const options = { event: 'pull_request', files: [] }
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]
    if (arg === '--event') options.event = args[++index]
    else if (arg === '--base') options.base = args[++index]
    else if (arg === '--head') options.head = args[++index]
    else if (arg === '--file') options.files.push(args[++index])
    else if (arg === '--json') options.json = true
    else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node scripts/ci/select-tests.mjs [--event NAME] [--base SHA] [--head SHA] [--file PATH]... [--json]')
      process.exit(0)
    } else throw new Error(`Unknown argument: ${arg}`)
  }
  return options
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const options = parseArgs(argv.slice(2))
  let paths = options.files
  if (options.event === 'pull_request' && paths.length === 0 && options.base && options.head) {
    try {
      paths = changedFiles(options.base, options.head)
    } catch (error) {
      stderr.write(`selector: could not diff ${options.base}...${options.head}: ${error.message}\n`)
    }
  }
  const selection = selectTests({ event: options.event, changedPaths: paths })
  stderr.write(`selector: ${selection.reason}\n`)
  if (options.json) {
    console.log(JSON.stringify(selection))
  } else {
    for (const step of STEPS) console.log(`${step}=${selection[step] ? 'true' : 'false'}`)
    console.log(`full=${selection.full ? 'true' : 'false'}`)
  }
}
