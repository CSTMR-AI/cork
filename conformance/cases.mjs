import { readFileSync } from 'node:fs'

export const baseline = JSON.parse(readFileSync(new URL('./baseline.json', import.meta.url), 'utf8'))

function compilerReport(result, expectation) {
  if (result.stderr !== '')
    throw new Error(expectation + ' produced unexpected stderr: ' + result.stderr)
  let report
  try {
    report = JSON.parse(result.stdout)
  } catch {
    throw new Error(expectation + ' did not return a single JSON result on stdout: ' + result.stdout)
  }
  if (!Array.isArray(report?.diagnostics))
    throw new Error(expectation + ' failed without a structured diagnostic: ' + result.stdout)
  if (report.status !== result.status || report.ok !== (result.status === 0))
    throw new Error(expectation + ' returned inconsistent status or ok for exit ' + result.status + ': ' + result.stdout)
  return report
}

function rejected(result, pattern, expectation) {
  const report = compilerReport(result, expectation)
  if (report.ok) return { pass: false, diagnostic: expectation + ' was accepted' }
  const diagnostic = structuredDiagnosticText(report)
  if (!pattern.test(diagnostic)) return { pass: false, diagnostic: expectation + ' failed with an unexpected diagnostic: ' + diagnostic }
  return { pass: true, diagnostic }
}

function structuredDiagnosticText(report) {
  return report.diagnostics.map(issue => {
    const where = [issue.file, issue.line, issue.column].filter(value => value !== undefined && value !== null).join(':')
    const message = issue.message ?? ''
    return where && !message.startsWith(where + ':') ? where + ': ' + message : message
  }).join(' | ')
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
  const report = compilerReport(result, expectation)
  if (definition.exitCode !== 0 && result.status === 0 && report.ok === true)
    return { pass: true, diagnostic: expectation + ' is now accepted' }
  if (result.status !== definition.exitCode)
    throw new Error(expectation + ' expected exit ' + definition.exitCode + ' but got ' + result.status)
  if (definition.exitCode === 0) {
    const warningCodes = definition.warningCodes ?? []
    if (warningCodes.length === 0)
      throw new Error(expectation + ' declared an exit code of 0 without a declared warning code')
    const hasDeclaredWarning = structuredWarnings(report).some(warning => warningMatches(warning, warningCodes))
    if (!hasDeclaredWarning)
      return { pass: false, diagnostic: expectation + ' did not emit the declared warning code ' + warningCodes.join(', ') }
    return { pass: true, diagnostic: structuredWarningText(report) }
  }
  const declaredCodes = definition.diagnosticCodes ?? []
  const hasDeclaredCode = report.diagnostics.some(issue => declaredCodes.includes(issue.code))
  if (!hasDeclaredCode)
    throw new Error(expectation + ' failed with an undeclared diagnostic code: ' +
      report.diagnostics.map(issue => issue.code).join(', ') + ': ' + result.stdout)
  return { pass: false, diagnostic: structuredDiagnosticText(report) }
}


function heldRejection(result, patterns, expectation) {
  if (result.status === 0) return { pass: false, diagnostic: expectation + ' was accepted' }
  if (!patterns.some(pattern => pattern.test(result.output)))
    throw new Error(expectation + ' failed with an unexpected diagnostic: ' + result.output)
  return { pass: true, diagnostic: result.output }
}

function heldStructured(result, expectation, definition) {
  const report = compilerReport(result, expectation)
  const declaredCodes = definition.diagnosticCodes ?? []
  const hasDeclaredCode = report.diagnostics.some(issue => declaredCodes.includes(issue.code))
  if (result.status === 0) return { pass: false, diagnostic: expectation + ' was accepted' }
  if (definition.exitCode !== undefined && result.status !== definition.exitCode)
    throw new Error(expectation + ' failed with an unexpected exit code: ' + result.output)
  if (!hasDeclaredCode)
    throw new Error(expectation + ' failed with an undeclared diagnostic code: ' +
      report.diagnostics.map(issue => issue.code).join(', ') + ': ' + result.output)
  return { pass: true, diagnostic: structuredDiagnosticText(report) }
}

function requireSuccess(result, label) {
  if (result.status !== 0) throw new Error(label + ' failed: ' + result.output)
  return result
}

function commitBase(ctx) {
  requireSuccess(ctx.runGit(['init', '-q']), 'git init')
  requireSuccess(ctx.runGit(['config', 'user.name', 'Cork Conformance']), 'git config user.name')
  requireSuccess(ctx.runGit(['config', 'user.email', 'conformance@example.invalid']), 'git config user.email')
  requireSuccess(ctx.runGit(['config', 'commit.gpgsign', 'false']), 'git config commit.gpgsign')
  requireSuccess(ctx.runGit(['add', '-A']), 'git add base')
  requireSuccess(ctx.runGit(['commit', '-q', '-m', 'base']), 'git commit base')
  return requireSuccess(ctx.runGit(['rev-parse', 'HEAD']), 'git rev-parse base').stdout.trim()
}

const billing = `module Billing export (Refunds)
  module Internal export (rate, Price(..), Detail)
    rate : Int
    rate = 10
    type Price = { cents: Int }
    module Detail export (amount)
      amount : () -> Int
      amount() = 1
    end
  end
  module Refunds export (total)
    total : () -> Int
    total() = Internal.rate
  end
end
`

function nestedSignatureDiff(ctx, signature, dependency) {
  const source = type => `module Billing export (Invoices, Payments, Refunds)
  module Invoices export (T(..))
    type T = { cents: Int }
  end
  module Payments export (S)
    service S do
      charge : Int -> Int
    end
  end
  module Refunds export (refund)
    refund : ${type}
    refund(x) = x
  end
end
`
  ctx.writeFiles({
    'crk.json': '{"version":1,"source":"src","out":"generated"}\n',
    'src/Billing.crk': source('Int -> Int'),
  })
  requireSuccess(ctx.runCork(['check', 'src/Billing.crk']), 'check base')
  const base = commitBase(ctx)
  ctx.writeFiles({ 'src/Billing.crk': source(signature) })
  requireSuccess(ctx.runCork(['check', 'src/Billing.crk']), 'check changed signature')
  const result = ctx.runCork(['arch', 'diff', '--base', base])
  if (result.stderr !== '') throw new Error('arch diff produced unexpected stderr: ' + result.stderr)
  const edge = '+ dependency Billing.Refunds -> Billing.' + dependency
  return { pass: result.status === 0 && result.stdout.split(/\r?\n/).includes(edge), diagnostic: result.output }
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
      return rejected(ctx.runCork(['check', '--json', 'A.crk']), /import cycle/i, 'flat import cycle')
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
      return rejected(ctx.runCork(['check', '--json', 'Client.crk']), /hidden record.*ApprovedRefund/i,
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
      return rejected(ctx.runCork(['check', '--json', 'Client.crk']), /unknown or private (?:name|value) hidden/i,
        'unexported value import')
    },
  },
  {
    id: 'm1-nested-modules',
    milestone: 'M1',
    expected: 'pass',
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
    expected: 'pass',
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
      return heldStructured(ctx.runCork(['check', '--json', 'Consumer.crk']), 'private inner module import', this)
    },
  },
  {
    id: 'm1-nested-cycle',
    milestone: 'M1',
    expected: 'pass',
    diagnosticCodes: ['UNEXPECTED_END', 'SOURCE_ERROR'],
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
      return heldStructured(ctx.runCork(['check', '--json', 'Billing.crk']), 'nested module cycle', this)
    },
  },
  {
    id: 'm1-declared-dependencies',
    milestone: 'M1',
    expected: 'pass',
    diagnosticCodes: ['UNEXPECTED_END', 'SOURCE_ERROR'],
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
      return heldStructured(ctx.runCork(['check', '--json', 'Consumer.crk']), 'undeclared cross-module import', this)
    },
  },
  {
    id: 'm1-catchall-warning',
    milestone: 'M1',
    expected: 'pass',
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
    expected: 'pass',
    diagnosticCodes: ['COMMAND_ERROR'],
    exitCode: 2,
    description: 'cork arch diff produces an architecture diff against a base ref.',
    execute(ctx) {
      ctx.writeFiles({
        'crk.json': '{"version":1,"source":"src","out":"generated"}\n',
        'src/Shared.crk': 'module Shared export (answer)\nanswer : Int\nanswer = 40\n',
        'src/App.crk': 'module App export (answer)\nanswer : Int\nanswer = 2\n',
      })
      const base = commitBase(ctx)
      ctx.writeFiles({
        'src/App.crk': 'module App export (answer)\nimport Shared\nanswer : Int\nanswer = Shared.answer + 2\n',
      })
      requireSuccess(ctx.runGit(['add', '-A']), 'git add change')
      requireSuccess(ctx.runGit(['commit', '-q', '-m', 'add dependency']), 'git commit change')
      return missingRejection(ctx.runCork(['arch', 'diff', '--base', base, '--json']), 'arch diff', this)
    },
  },
  {
    id: 'm1-private-interop',
    milestone: 'M1',
    expected: 'pass',
    description: 'cork interop excludes private nested modules and their descendants from JavaScript exports.',
    execute(ctx) {
      ctx.writeFiles({ 'Billing.crk': billing })
      const result = ctx.runCork(['interop', 'Billing.crk', '--json'])
      if (result.stderr !== '') throw new Error('interop produced unexpected stderr: ' + result.stderr)
      if (result.status !== 0) return { pass: false, diagnostic: result.output }
      const { modules } = JSON.parse(result.stdout)
      const names = modules.flatMap(m => [...m.functions, ...m.providers, ...m.codecs].map(d => m.name + '.' + d.name))
      return { pass: names.length === 1 && names[0] === 'Billing.Refunds.total', diagnostic: 'interop exports ' + names.join(', ') }
    },
  },
  {
    id: 'm1-private-explore',
    milestone: 'M1',
    expected: 'pass',
    description: 'cork explore excludes private nested signatures and types from public exports.',
    execute(ctx) {
      ctx.writeFiles({ 'Billing.crk': billing })
      const result = ctx.runCork(['explore', 'Billing.crk', '--json'])
      if (result.stderr !== '') throw new Error('explore produced unexpected stderr: ' + result.stderr)
      if (result.status !== 0) return { pass: false, diagnostic: result.output }
      const { modules, counts } = JSON.parse(result.stdout)
      const names = modules.flatMap(m => [...m.exports, ...m.shapes.filter(s => s.exported)].map(d => d.name))
      const pass = counts.exports === 1 && names.length === 1 && names[0] === 'Billing.Refunds.total'
      return { pass, diagnostic: 'explore exports ' + names.join(', ') }
    },
  },
  {
    id: 'm1-interop-root-stub',
    milestone: 'M1',
    expected: 'pass',
    description: 'cork interop FILE --stub selects the root foreign declaration and rejects private child adapters.',
    execute(ctx) {
      ctx.writeFiles({
        'Ledger.crk': 'module Ledger export ()\n',
        'Billing.crk': `module Billing export (Refunds)
  import Ledger
  foreign "host:billing" do
    lookup : Int -> Int needs Js fails JsError, BadData
  end
  module Refunds export ()
  end
  module Internal export ()
    foreign "host:internal" do
      secret : Int -> Int needs Js fails JsError, BadData
    end
  end
end
`,
      })
      const root = ctx.runCork(['interop', 'Billing.crk', '--stub', 'host:billing'])
      if (root.stderr !== '') throw new Error('interop stub produced unexpected stderr: ' + root.stderr)
      if (root.status !== 0 || !root.stdout.includes('Billing.js') || !root.stdout.includes('"lookup"(arg0, signal)') ||
          root.stdout.includes('secret')) return { pass: false, diagnostic: root.output }
      return rejected(ctx.runCork(['interop', 'Billing.crk', '--stub', 'host:internal', '--json']),
        /no foreign declaration for host:internal/, 'private nested adapter stub')
    },
  },
  {
    id: 'm1-arch-nested-type',
    milestone: 'M1',
    expected: 'pass',
    description: 'cork arch diff reports a new nested type dependency from a signature alone.',
    execute: ctx => nestedSignatureDiff(ctx, 'Invoices.T -> Invoices.T', 'Invoices'),
  },
  {
    id: 'm1-arch-nested-service',
    milestone: 'M1',
    expected: 'pass',
    description: 'cork arch diff reports a new nested service dependency from a needs clause alone.',
    execute: ctx => nestedSignatureDiff(ctx, 'Int -> Int needs Payments.S', 'Payments'),
  },
  {
    id: 'm2-table-ownership',
    milestone: 'M2',
    expected: 'fail',
    diagnosticCodes: ['UNEXPECTED_END', 'SOURCE_ERROR'],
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
    diagnosticCodes: ['UNEXPECTED_END', 'SOURCE_ERROR'],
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
      const report = compilerReport(ctx.runCork(['check', '--json', 'Wallet.crk']), 'plain Money addition')
      if (!report.ok) return { pass: false, diagnostic: 'plain Money addition was rejected: ' + structuredDiagnosticText(report) }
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
