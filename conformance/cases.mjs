import { readFileSync } from 'node:fs'

export const baseline = JSON.parse(readFileSync(new URL('./baseline.json', import.meta.url), 'utf8'))

function rejected(result, pattern, expectation) {
  if (result.status === 0) return { pass: false, diagnostic: expectation + ' was accepted' }
  if (!pattern.test(result.output)) return { pass: false, diagnostic: expectation + ' failed with an unexpected diagnostic: ' + result.output }
  return { pass: true, diagnostic: result.output }
}

function missingRejection(result, patterns, expectation) {
  if (result.status === 0) return { pass: true, diagnostic: expectation + ' is now accepted' }
  if (!patterns.some(pattern => pattern.test(result.output)))
    throw new Error(expectation + ' failed with an unexpected diagnostic: ' + result.output)
  return { pass: false, diagnostic: result.output }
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
      const result = ctx.runCork(['check', 'Billing.crk'])
      if (result.status !== 0) {
        if (!/(?:nested module|module syntax|unexpected end|expected end|end without opener|unexpected)/i.test(result.output))
          throw new Error('nested modules failed with an unexpected diagnostic: ' + result.output)
        return { pass: false, diagnostic: result.output }
      }
      return { pass: true, diagnostic: 'nested module parsed and checked' }
    },
  },
  {
    id: 'm1-private-internals',
    milestone: 'M1',
    expected: 'fail',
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
      return missingRejection(ctx.runCork(['check', 'Consumer.crk']), [
        /(?:private|hidden|not exported|unavailable|denied|forbidden|not accessible|inaccessible|encapsulat)/i,
        /expected\s*, found \./i,
        /(?:unexpected end|expected end|end without opener|nested module|module syntax)/i,
      ], 'private inner module import')
    },
  },
  {
    id: 'm1-nested-cycle',
    milestone: 'M1',
    expected: 'fail',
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
      return missingRejection(ctx.runCork(['check', 'Billing.crk']), [
        /cycle/i,
        /(?:unexpected end|expected end|end without opener|nested module|module syntax)/i,
      ], 'nested module cycle')
    },
  },
  {
    id: 'm1-declared-dependencies',
    milestone: 'M1',
    expected: 'fail',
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
      return missingRejection(ctx.runCork(['check', 'Consumer.crk']), [
        /(?:undeclared|not declared|disallowed|not allowed|not listed|missing dependency)/i,
        /(?:unexpected end|expected end|end without opener|nested module|module syntax)/i,
      ], 'undeclared cross-module import')
    },
  },
  {
    id: 'm1-catchall-warning',
    milestone: 'M1',
    expected: 'fail',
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
      const result = ctx.runCork(['check', '.'])
      if (result.status !== 0) throw new Error('high fan-in check failed: ' + result.output)
      if (!/\bShared\b/.test(result.output) || !/\bwarn(?:ing)?\b/i.test(result.output) ||
          !/(?:catch-?all|high[- ]fan[- ]?in|fan[- ]?in)/i.test(result.output))
        return { pass: false, diagnostic: 'high fan-in module checked without a catch-all warning naming Shared: ' + result.output }
      return { pass: true, diagnostic: result.output }
    },
  },
  {
    id: 'm1-arch-diff',
    milestone: 'M1',
    expected: 'fail',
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
      const result = ctx.runCork(['arch', 'diff', '--base', base])
      if (result.status === 0) {
        if (!/Shared/.test(result.output) || !/(?:dependenc|import|added|changed|diff)/i.test(result.output))
          throw new Error('arch diff succeeded without describing the new dependency: ' + result.output)
        return { pass: true, diagnostic: result.output }
      }
      if (!/(?:Unknown command arch|arch.*(?:unknown|not implemented))/i.test(result.output))
        throw new Error('arch diff failed with an unexpected diagnostic: ' + result.output)
      return { pass: false, diagnostic: result.output }
    },
  },
  {
    id: 'm2-table-ownership',
    milestone: 'M2',
    expected: 'fail',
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
      const result = ctx.runCork(['check', 'Orders.crk'])
      return missingRejection(result, [
        /(?:owner|owns table|owned by).*Billing|Billing.*(?:owner|owns table|owned by)/i,
        /(?:unexpected end|expected end|end without opener|nested module|module syntax)/i,
      ], 'cross-module table write')
    },
  },
  {
    id: 'm3-todo-proof',
    milestone: 'M3',
    expected: 'fail',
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
      const result = ctx.runCork(['check', 'TodoSync.crk'])
      return missingRejection(result, [
        /(?:owner|owns table|owned by).*Todos|Todos.*(?:owner|owns table|owned by)/i,
        /(?:unexpected end|expected end|end without opener|nested module|module syntax)/i,
      ], 'cross-module write to the to-do table')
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
      const result = ctx.runCork(['check', 'Refunds.crk'])
      return missingRejection(result, [
        /(?:capabilit|narrow|restrict|effect|permitted|allowed).*(?:Database|RefundWriter)|(?:Database|RefundWriter).*(?:capabilit|narrow|restrict|effect|permitted|allowed)/i,
        /expected \), found needs/i,
      ], 'narrow capability effect violation')
    },
  },
  {
    id: 'm5-module-cards',
    milestone: 'M5',
    expected: 'fail',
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
      const result = ctx.runCork(['card'])
      if (result.status === 0) {
        if (!/Billing/.test(result.output) || !/(?:card|interface|export|owned|dependenc|capabilit)/i.test(result.output))
          throw new Error('card command succeeded without producing a module card: ' + result.output)
        return { pass: true, diagnostic: result.output }
      }
      if (!/(?:Unknown command card|card.*(?:unknown|not implemented))/i.test(result.output))
        throw new Error('card command failed with an unexpected diagnostic: ' + result.output)
      return { pass: false, diagnostic: result.output }
    },
  },
]
