import { readFileSync } from 'node:fs'

export const baseline = JSON.parse(readFileSync(new URL('./baseline.json', import.meta.url), 'utf8'))

function rejected(result, pattern, expectation) {
  if (result.status === 0) return { pass: false, diagnostic: expectation + ' was accepted' }
  if (!pattern.test(result.output)) return { pass: false, diagnostic: expectation + ' failed with an unexpected diagnostic: ' + result.output }
  return { pass: true, diagnostic: result.output }
}

function parseStructured(result) {
  if (!result || typeof result.stdout !== 'string') return null
  try { return JSON.parse(result.stdout) } catch { return null }
}

function structuredDiagnosticText(report) {
  const diagnostics = Array.isArray(report?.diagnostics) ? report.diagnostics : []
  return diagnostics.map(issue => {
    const where = [issue.file, issue.line, issue.column].filter(value => value !== undefined && value !== null).join(':')
    return (where ? where + ': ' : '') + (issue.message ?? '')
  }).join(' | ')
}

function uncaughtIn(stderr) {
  const text = String(stderr ?? '')
  return /\b(?:TypeError|ReferenceError|RangeError|SyntaxError|URIError|EvalError|AggregateError|Error)\b/.test(text) ||
    /\bUncaught\b/.test(text) ||
    /^\s*at\s+[^\n]*:\d+:\d+[^\n]*$/m.test(text)
}

function structuredWarnings(report) {
  return Array.isArray(report?.warnings) ? report.warnings : []
}

function warningMatches(warning, codes) {
  if (typeof warning === 'string') return codes.includes(warning)
  return typeof warning?.code === 'string' && codes.includes(warning.code)
}

function structuredWarningText(report) {
  return structuredWarnings(report).map(warning => {
    if (typeof warning === 'string') return warning
    const where = [warning.file, warning.line, warning.column].filter(value => value !== undefined && value !== null).join(':')
    return (where ? where + ': ' : '') + (warning.message ?? warning.code ?? '')
  }).join(' | ')
}

function missingRejection(result, expectation, definition) {
  if (uncaughtIn(result.stderr))
    throw new Error(expectation + ' failed with an uncaught exception on stderr: ' + result.stderr)
  const report = parseStructured(result)
  if (!report || typeof report !== 'object' || !Array.isArray(report.diagnostics))
    throw new Error(expectation + ' failed without a structured diagnostic: ' + result.output)
  const warningCodes = definition.warningCodes ?? []
  const declaredCodes = definition.diagnosticCodes ?? []
  if (definition.exitCode === 0) {
    if (warningCodes.length === 0)
      throw new Error(expectation + ' declared an exit code of 0 without a declared warning code')
    if (result.status !== 0)
      throw new Error(expectation + ' failed with an unexpected exit code: ' + result.output)
    const hasDeclaredWarning = warningCodes.some(code => structuredWarnings(report).some(warning => warningMatches(warning, [code])))
    if (!hasDeclaredWarning)
      return { pass: false, diagnostic: expectation + ' did not emit the declared warning code ' + warningCodes.join(', ') }
    return { pass: true, diagnostic: structuredWarningText(report) }
  }
  if (result.status === 0 || report.ok === true)
    return { pass: true, diagnostic: expectation + ' is now accepted' }
  if (definition.exitCode !== undefined && result.status !== definition.exitCode)
    throw new Error(expectation + ' failed with an unexpected exit code: ' + result.output)
  const hasDeclaredCode = report.diagnostics.some(issue => declaredCodes.includes(issue.code))
  if (!hasDeclaredCode)
    throw new Error(expectation + ' failed with an undeclared diagnostic code: ' +
      report.diagnostics.map(issue => issue.code).join(', ') + ': ' + result.output)
  return { pass: false, diagnostic: structuredDiagnosticText(report) }
}

function requireSuccess(result, label) {
  if (result.status !== 0) throw new Error(label + ' failed: ' + result.output)
  return result
}

export const cases = [
  {
    id: 'flat-import-cycle',
    milestone: 'M0',
    expected: 'pass',
    description: 'Two file modules importing each other are rejected with an import cycle error.',
    execute(ctx) {
      ctx.writeFiles({
        'A.crk': 'module A export ()\nimport B\n',
        'B.crk': 'module B export ()\nimport A\n',
      })
      return rejected(ctx.runCork(['check', 'A.crk']), /import cycle/i, 'flat import cycle')
    },
  },
  {
    id: 'opaque-type-protection',
    milestone: 'M0',
    expected: 'pass',
    description: 'Another module cannot construct the opaque type ApprovedRefund.',
    execute(ctx) {
      ctx.writeFiles({
        'Refunds.crk': `module Refunds export (ApprovedRefund, approve)
opaque type ApprovedRefund = { refund_id: Int }
approve : Int -> ApprovedRefund
approve(refund_id) = { refund_id: refund_id }
`,
        'Client.crk': `module Client export (forged)
import Refunds (ApprovedRefund)
forged : ApprovedRefund
forged = { refund_id: 1 }
`,
      })
      return rejected(ctx.runCork(['check', 'Client.crk']), /hidden record.*ApprovedRefund/i,
        'opaque ApprovedRefund construction')
    },
  },
  {
    id: 'explicit-exports',
    milestone: 'M0',
    expected: 'pass',
    description: 'Importing an unexported value from another module is rejected.',
    execute(ctx) {
      ctx.writeFiles({
        'Ledger.crk': `module Ledger export (visible)
hidden : Int
hidden = 42
visible : Int
visible = hidden
`,
        'Client.crk': `module Client export (read)
import Ledger (hidden)
read : Int
read = hidden
`,
      })
      return rejected(ctx.runCork(['check', 'Client.crk']), /unknown or private (?:name|value) hidden/i,
        'unexported value import')
    },
  },
  {
    id: 'm1-nested-modules',
    milestone: 'M1',
    expected: 'fail',
    diagnosticCodes: ['UNEXPECTED_END'],
    exitCode: 1,
    description: 'Nested module syntax inside a module file parses and checks.',
    execute(ctx) {
      ctx.writeFiles({
        'Billing.crk': `module Billing export (Refunds)
  module Refunds export (total)
    total : () -> Int
    total() = 42
  end
end
`,
      })
      return missingRejection(ctx.runCork(['check', '--json', 'Billing.crk']), 'nested modules', this)
    },
  },
  {
    id: 'm1-private-internals',
    milestone: 'M1',
    expected: 'fail',
    diagnosticCodes: ['SOURCE_ERROR'],
    exitCode: 1,
    description: 'A private inner module cannot be imported from outside its parent module.',
    execute(ctx) {
      ctx.writeFiles({
        'Billing.crk': `module Billing export (total)
  module Internal export (rate)
    rate : Int
    rate = 10
  end
  total : () -> Int
  total() = Internal.rate
end
`,
        'Consumer.crk': `module Consumer export (leak)
import Billing.Internal
leak : Int
leak = Billing.Internal.rate
`,
      })
      return missingRejection(ctx.runCork(['check', '--json', 'Consumer.crk']), 'private inner module import', this)
    },
  },
  {
    id: 'm1-nested-cycle',
    milestone: 'M1',
    expected: 'fail',
    diagnosticCodes: ['UNEXPECTED_END'],
    exitCode: 1,
    description: 'A cycle involving nested modules is rejected.',
    execute(ctx) {
      ctx.writeFiles({
        'Billing.crk': `module Billing export (Refunds)
  module Refunds export (check)
    import Orders
    check : () -> Bool
    check() = Orders.ready()
  end
end
`,
        'Orders.crk': `module Orders export (ready)
  uses Billing.Refunds
  ready : () -> Bool
  ready() = Billing.Refunds.check()
end
`,
      })
      return missingRejection(ctx.runCork(['check', '--json', 'Billing.crk']), 'nested module cycle', this)
    },
  },
  {
    id: 'm1-declared-dependencies',
    milestone: 'M1',
    expected: 'fail',
    diagnosticCodes: ['UNEXPECTED_END'],
    exitCode: 1,
    description: 'An undeclared cross-module import is rejected when allowed dependencies are declared.',
    execute(ctx) {
      ctx.writeFiles({
        'Listed.crk': 'module Listed export (value)\nvalue : Int\nvalue = 1\n',
        'Unlisted.crk': 'module Unlisted export (answer)\nanswer : Int\nanswer = 42\n',
        'Consumer.crk': `module Consumer export (answer)
  uses Listed
  import Unlisted
  answer : Int
  answer = Unlisted.answer
end
`,
      })
      return missingRejection(ctx.runCork(['check', '--json', 'Consumer.crk']), 'undeclared cross-module import', this)
    },
  },
  {
    id: 'm1-catchall-warning',
    milestone: 'M1',
    expected: 'fail',
    warningCodes: ['CATCHALL_WARNING'],
    exitCode: 0,
    description: 'A high fan-in catch-all common/shared module emits a warning.',
    execute(ctx) {
      const files = {
        'Shared.crk': 'module Shared export (value)\nvalue : Int\nvalue = 7\n',
      }
      const imports = [], values = []
      for (let index = 1; index <= 12; index++) {
        files['Consumer' + index + '.crk'] = `module Consumer${index} export (value)
import Shared
value : Int
value = Shared.value
`
        imports.push('import Consumer' + index)
        values.push('Consumer' + index + '.value')
      }
      files['Main.crk'] = `module Main export (total)
${imports.join('\n')}
total : () -> Int
total() = ${values.join(' + ')}
`
      ctx.writeFiles(files)
      return missingRejection(ctx.runCork(['check', '--json', '.']), 'high fan-in catch-all warning', this)
    },
  },
  {
    id: 'm1-arch-diff',
    milestone: 'M1',
    expected: 'fail',
    diagnosticCodes: ['COMMAND_ERROR'],
    exitCode: 2,
    description: 'cork arch diff produces an architecture diff against a base ref.',
    execute(ctx) {
      ctx.writeFiles({
        'crk.json': '{"version":1,"source":"src","out":"generated"}\n',
        'src/Shared.crk': 'module Shared export (answer)\nanswer : Int\nanswer = 40\n',
        'src/App.crk': 'module App export (answer)\nanswer : Int\nanswer = 2\n',
      })
      requireSuccess(ctx.runGit(['init', '-q']), 'git init')
      requireSuccess(ctx.runGit(['config', 'user.name', 'Cork Conformance']), 'git config user.name')
      requireSuccess(ctx.runGit(['config', 'user.email', 'conformance@example.invalid']), 'git config user.email')
      requireSuccess(ctx.runGit(['config', 'commit.gpgsign', 'false']), 'git config commit.gpgsign')
      requireSuccess(ctx.runGit(['add', '-A']), 'git add base')
      requireSuccess(ctx.runGit(['commit', '-q', '-m', 'base']), 'git commit base')
      const base = requireSuccess(ctx.runGit(['rev-parse', 'HEAD']), 'git rev-parse base').stdout.trim()
      ctx.writeFiles({
        'src/App.crk': 'module App export (answer)\nimport Shared\nanswer : Int\nanswer = Shared.answer + 2\n',
      })
      requireSuccess(ctx.runGit(['add', '-A']), 'git add change')
      requireSuccess(ctx.runGit(['commit', '-q', '-m', 'add dependency']), 'git commit change')
      return missingRejection(ctx.runCork(['arch', 'diff', '--base', base, '--json']), 'arch diff', this)
    },
  },
  {
    id: 'm2-table-ownership',
    milestone: 'M2',
    expected: 'fail',
    diagnosticCodes: ['UNEXPECTED_END'],
    exitCode: 1,
    description: 'A cross-module write to an owned table fails to compile and names the owner.',
    execute(ctx) {
      ctx.writeFiles({
        'Billing.crk': `module Billing export (Refunds)
  module Refunds export (refunds_view)
    owns table refunds
    publishes view refunds_view
  end
end
`,
        'Orders.crk': `module Orders export (tamper)
  uses Billing.Refunds
  tamper : () -> Unit
  tamper() = Billing.Refunds.refunds.write(1, 100)
end
`,
      })
      return missingRejection(ctx.runCork(['check', '--json', 'Orders.crk']), 'cross-module table write', this)
    },
  },
  {
    id: 'm3-todo-proof',
    milestone: 'M3',
    expected: 'fail',
    diagnosticCodes: ['UNEXPECTED_END'],
    exitCode: 1,
    description: 'The to-do proof app uses nested modules and rejects a cross-module write to its owned table, naming the owner.',
    execute(ctx) {
      ctx.writeFiles({
        'Todos.crk': `module Todos export (Store)
  module Store export (todos_view)
    owns table todos
    publishes view todos_view
  end
end
`,
        'TodoSync.crk': `module TodoSync export (overwrite)
  uses Todos.Store
  overwrite : () -> Unit
  overwrite() = Todos.Store.todos.write(1, false)
end
`,
      })
      return missingRejection(ctx.runCork(['check', '--json', 'TodoSync.crk']), 'cross-module write to the to-do table', this)
    },
  },
  {
    id: 'm4-currency-money',
    milestone: 'M4',
    expected: 'gap',
    gap: 'Plain Money cannot distinguish currencies',
    description: 'Plain Money addition is accepted and the two operands carry no currency distinction.',
    execute(ctx) {
      ctx.writeFiles({
        'Wallet.crk': `module Wallet export (Money, add, first, second, combined)
type Money do
  Money(Int)
end
add : (Money, Money) -> Money
add(Money(left), Money(right)) = Money(left + right)
first : Money
first = Money(500)
second : Money
second = Money(800)
combined : Money
combined = add(first, second)
`,
      })
      const result = ctx.runCork(['check', 'Wallet.crk'])
      if (result.status !== 0) return { pass: false, diagnostic: 'plain Money addition was rejected: ' + result.output }
      return { pass: true, diagnostic: 'plain Money addition accepted with no currency distinction' }
    },
  },
  {
    id: 'm4-narrow-capabilities',
    milestone: 'M4',
    expected: 'fail',
    diagnosticCodes: ['SOURCE_ERROR'],
    exitCode: 1,
    description: 'A narrow capability declaration on an export restricts effect access.',
    execute(ctx) {
      ctx.writeFiles({
        'Refunds.crk': `module Refunds export (pay needs RefundWriter)
service RefundWriter do
  write_refund : Int -> Unit
end
service Database do
  write : Int -> Unit
end
pay : Int -> Unit needs Database, RefundWriter
pay(id) = do
  RefundWriter.write_refund(id)
  Database.write(id)
end
`,
      })
      return missingRejection(ctx.runCork(['check', '--json', 'Refunds.crk']), 'narrow capability effect violation', this)
    },
  },
  {
    id: 'm5-module-cards',
    milestone: 'M5',
    expected: 'fail',
    diagnosticCodes: ['COMMAND_ERROR'],
    exitCode: 2,
    description: 'cork card generates a module card.',
    execute(ctx) {
      ctx.writeFiles({
        'crk.json': '{"version":1,"source":"src","out":"generated"}\n',
        'src/Billing.crk': `module Billing export (Money, price)
type Money do
  Money(Int)
end
price : Int
price = 100
`,
      })
      return missingRejection(ctx.runCork(['card', '--json']), 'module cards', this)
    },
  },
]
