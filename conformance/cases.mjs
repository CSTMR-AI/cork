import { projectFiles } from '../examples/m3-todo/project.mjs'

export { default as baseline } from './baseline.json' with { type: 'json' }

function checkM4(source) {
  return ctx => {
    ctx.writeFiles({ 'Wallet.crk': source })
    return ctx.runCork(['check', '--json', 'Wallet.crk'])
  }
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

function nestedSignatureDiff(ctx, signature) {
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
  return ctx.runCork(['arch', 'diff', '--base', base, '--json'])
}

function checkTodo(fault) {
  return ctx => {
    ctx.writeFiles(projectFiles(fault))
    return ctx.runCork(['check', '--json'])
  }
}

function initializationCycle(id, file, files, line, path) {
  const message = 'constant initialization cycle through ' + path
  return ['check', 'build'].map(command => ({
    id: 'm6-init-' + id + '-' + command,
    milestone: 'M6',
    description: command + ' rejects a constant initialization cycle through ' + path,
    expected: command === 'check'
      ? { exitCode: 1, ok: false, diagnosticCodes: ['SOURCE_ERROR'], command, stderr: '',
          diagnosticMessages: [message] }
      : { exitCode: 2, ok: false, diagnosticCodes: ['COMMAND_ERROR'], command, stderr: '',
          diagnosticMessages: [file + ': ' + line + ':1: ' + message] },
    execute(ctx) {
      ctx.writeFiles(files)
      return ctx.runCork([command, '--json', file])
    },
  }))
}

function checkSignIn(body) {
  return ctx => {
    ctx.writeFiles({ 'Intruder.crk': 'module Intruder export ()\nimport SignIn\n' + body })
    return ctx.runCork(['check', '--json', 'Intruder.crk'])
  }
}

function signInCase(id, description, code, message, body) {
  return {
    id, milestone: 'M11', description,
    expected: { exitCode: 1, ok: false, diagnosticCodes: [code], command: 'check', stderr: '',
      diagnosticMessages: [message] },
    execute: checkSignIn(body),
  }
}

// The reproducer from #23, unchanged. Its host script reports what it saw.
const defectProgram = `module App export (save)
  owns table rows
  transaction update(rows)
  save : () -> Unit needs Database, Clock
  save() = race do
    ensure do
      transaction update do rows.write(1, 7) end
    cleanup status do
      Clock.wait(milliseconds(1))
      rows.write(3, 9)
    end
    rows.write(2, 8)
  end
end
`

const defectHost = `import {start} from './out/App.js'
import {database,simulatedStore,real_clock} from './out/crk_runtime.js'

const store = simulatedStore()
const adapter = {
  ...store,
  begin(keys) {
    return {...store.begin(keys), commit() { throw null }}
  },
  write(key,id,value) {
    if (id === 3n) throw Error('cleanup')
    store.write(key,id,value)
  }
}

const app = await start({
  Database:database(adapter),
  Clock:real_clock
})

let seen = 'no defect'
try { await app.save() }
catch (e) { seen = e.name+' '+(e.cause?.message ?? e.cause) }
const rows = [1n,2n].map(id => String(store.read('App.rows',id))).join(' ')
await app.stop()
console.log(JSON.stringify({status:0,ok:true,command:'run',diagnostics:[
  {code:'DEFECT',message:seen},{code:'ROWS',message:rows}]}))
`

export const cases = [
  {
    id: 'flat-import-cycle',
    milestone: 'M0',
    expected: { exitCode: 1, ok: false, diagnosticCodes: ['SOURCE_ERROR'], command: 'check', stderr: '' },
    description: 'Two file modules importing each other are rejected with an import cycle error.',
    execute(ctx) {
      ctx.writeFiles({
        'A.crk': 'module A export ()\nimport B\n',
        'B.crk': 'module B export ()\nimport A\n',
      })
      return ctx.runCork(['check', '--json', 'A.crk'])
    },
  },
  {
    id: 'opaque-type-protection',
    milestone: 'M0',
    expected: { exitCode: 1, ok: false, diagnosticCodes: ['SOURCE_ERROR'], command: 'check', stderr: '' },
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
      return ctx.runCork(['check', '--json', 'Client.crk'])
    },
  },
  {
    id: 'explicit-exports',
    milestone: 'M0',
    expected: { exitCode: 1, ok: false, diagnosticCodes: ['PRIVATE_NAME'], command: 'check', stderr: '' },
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
      return ctx.runCork(['check', '--json', 'Client.crk'])
    },
  },
  {
    id: 'm1-nested-modules',
    milestone: 'M1',
    expected: { exitCode: 0, ok: true, diagnosticCodes: [], command: 'check', stderr: '' },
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
      return ctx.runCork(['check', '--json', 'Billing.crk'])
    },
  },
  {
    id: 'm1-private-internals',
    milestone: 'M1',
    expected: { exitCode: 1, ok: false, diagnosticCodes: ['SOURCE_ERROR'], command: 'check', stderr: '' },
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
      return ctx.runCork(['check', '--json', 'Consumer.crk'])
    },
  },
  {
    id: 'm1-nested-cycle',
    milestone: 'M1',
    expected: { exitCode: 1, ok: false, diagnosticCodes: ['SOURCE_ERROR'], command: 'check', stderr: '' },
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
      return ctx.runCork(['check', '--json', 'Billing.crk'])
    },
  },
  {
    id: 'm1-declared-dependencies',
    milestone: 'M1',
    expected: { exitCode: 1, ok: false, diagnosticCodes: ['SOURCE_ERROR'], command: 'check', stderr: '' },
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
      return ctx.runCork(['check', '--json', 'Consumer.crk'])
    },
  },
  {
    id: 'm1-catchall-warning',
    milestone: 'M1',
    expected: { exitCode: 0, ok: true, diagnosticCodes: ['CATCHALL_WARNING'], command: 'check', stderr: '' },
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
      return ctx.runCork(['check', '--json', '.'])
    },
  },
  {
    id: 'm1-arch-diff',
    milestone: 'M1',
    expected: { exitCode: 0, ok: true, diagnosticCodes: [], command: 'arch', stderr: '' },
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
      return ctx.runCork(['arch', 'diff', '--base', base, '--json'])
    },
  },
  {
    id: 'm1-private-interop',
    milestone: 'M1',
    expected: { exitCode: 0, ok: true, diagnosticCodes: [], command: 'interop', stderr: '' },
    description: 'cork interop excludes private nested modules and their descendants from JavaScript exports.',
    execute(ctx) {
      ctx.writeFiles({ 'Billing.crk': billing })
      return ctx.runCork(['interop', 'Billing.crk', '--json'])
    },
  },
  {
    id: 'm1-private-explore',
    milestone: 'M1',
    expected: { exitCode: 0, ok: true, diagnosticCodes: [], command: 'explore', stderr: '' },
    description: 'cork explore excludes private nested signatures and types from public exports.',
    execute(ctx) {
      ctx.writeFiles({ 'Billing.crk': billing })
      return ctx.runCork(['explore', 'Billing.crk', '--json'])
    },
  },
  {
    id: 'm1-interop-root-stub',
    milestone: 'M1',
    expected: { exitCode: 1, ok: false, diagnosticCodes: ['COMMAND_ERROR'], command: 'interop', stderr: '' },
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
      requireSuccess(ctx.runCork(['interop', 'Billing.crk', '--stub', 'host:billing']), 'root adapter stub')
      return ctx.runCork(['interop', 'Billing.crk', '--stub', 'host:internal', '--json'])
    },
  },
  {
    id: 'm1-arch-nested-type',
    milestone: 'M1',
    expected: { exitCode: 0, ok: true, diagnosticCodes: [], command: 'arch', stderr: '' },
    description: 'cork arch diff reports a new nested type dependency from a signature alone.',
    execute: ctx => nestedSignatureDiff(ctx, 'Invoices.T -> Invoices.T'),
  },
  {
    id: 'm1-arch-nested-service',
    milestone: 'M1',
    expected: { exitCode: 0, ok: true, diagnosticCodes: [], command: 'arch', stderr: '' },
    description: 'cork arch diff reports a new nested service dependency from a needs clause alone.',
    execute: ctx => nestedSignatureDiff(ctx, 'Int -> Int needs Payments.S'),
  },
  {
    id: 'm2-table-ownership',
    milestone: 'M2',
    expected: {
      exitCode: 1, ok: false, diagnosticCodes: ['TABLE_OWNERSHIP'], command: 'check', stderr: '',
      diagnosticMessages: ['Billing.Refunds owns table refunds. Only the owner may access it directly. Read through view Billing.Refunds.refunds_view'],
    },
    description: 'A cross-module write to an owned table fails to compile and names the owner and published view.',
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
      return ctx.runCork(['check', '--json', 'Orders.crk'])
    },
  },
  {
    id: 'm3-todo-clean',
    milestone: 'M3',
    description: 'The unchanged to-do project checks without warnings.',
    expected: { exitCode: 0, ok: true, diagnosticCodes: [], command: 'check', stderr: '' },
    execute: checkTodo(),
  },
  {
    id: 'm3-todo-proof',
    milestone: 'M3',
    description: 'TodoApp cannot overwrite a title directly, even with a correctly typed value.',
    expected: {
      exitCode: 1, ok: false, diagnosticCodes: ['TABLE_OWNERSHIP'], command: 'check', stderr: '',
      diagnosticMessages: ['Todos.Store owns table todos. Only the owner may access it directly. Read through view Todos.Store.todos_view'],
    },
    execute: checkTodo('write'),
  },
  {
    id: 'm3-todo-cycle',
    milestone: 'M3',
    description: 'Importing TodoApp from its nested store closes an import cycle.',
    expected: {
      exitCode: 1, ok: false, diagnosticCodes: ['SOURCE_ERROR'], command: 'check', stderr: '',
      diagnosticMessages: ['import cycle TodoApp -> Todos.Store -> TodoApp'],
    },
    execute: checkTodo('cycle'),
  },
  {
    id: 'm3-todo-internals',
    milestone: 'M3',
    description: 'TodoApp cannot import the private title helpers.',
    expected: {
      exitCode: 1, ok: false, diagnosticCodes: ['SOURCE_ERROR'], command: 'check', stderr: '',
      diagnosticMessages: ['cannot import private module Todos.Internal (owner Todos exports (Store))'],
    },
    execute: checkTodo('internals'),
  },
  {
    id: 'm4-currency-money',
    milestone: 'M4',
    expected: { exitCode: 1, ok: false, diagnosticCodes: ['TYPE_MISMATCH'], command: 'check', stderr: '',
      diagnosticMessages: ['expected Money.AUD, found Money.NZD'] },
    description: 'Adding AUD to NZD requires explicit conversion.',
    execute: checkM4(`module Wallet export (combined)
import Money
combined : Money.Money(Money.AUD)
combined = Money.add(Money.of(Money.AUD, 500), Money.of(Money.NZD, 800))
`),
  },
  {
    id: 'm4-narrow-capabilities',
    milestone: 'M4',
    description: 'An export restricted to RefundWriter cannot access Database.',
    expected: { exitCode: 1, ok: false, diagnosticCodes: ['CAPABILITY_EXCEEDED'], command: 'check', stderr: '',
      diagnosticMessages: ['Export pay requires Database, which is outside its declared capabilities (RefundWriter)'] },
    execute: checkM4(`module Wallet export (pay needs RefundWriter)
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
`),
  },
  {
    id: 'm4-valid-capabilities',
    milestone: 'M4',
    description: 'A writer can use its granted service.',
    expected: { exitCode: 0, ok: true, diagnosticCodes: [], command: 'check', stderr: '' },
    execute: checkM4(`module Wallet export (pay needs RefundWriter)
service RefundWriter do write : Int -> Unit end
pay : Int -> Unit needs RefundWriter
pay(id) = RefundWriter.write(id)
`),
  },
  {
    id: 'm4-pure-export',
    milestone: 'M4',
    description: 'An empty capability bound forbids a service call.',
    expected: { exitCode: 1, ok: false, diagnosticCodes: ['CAPABILITY_EXCEEDED'], command: 'check', stderr: '',
      diagnosticMessages: ['Export pure_fn requires Clock, which is outside its declared capabilities (none)'] },
    execute: checkM4(`module Wallet export (pure_fn needs ())
pure_fn : () -> Unit needs Clock
pure_fn() = Clock.wait(seconds(1))
`),
  },
  {
    id: 'm4-convert-money',
    milestone: 'M4',
    description: 'An explicit directional rate converts AUD to NZD.',
    expected: { exitCode: 0, ok: true, diagnosticCodes: [], command: 'check', stderr: '' },
    execute: checkM4(`module Wallet export (converted)
import Money
converted : () -> Money.Money(Money.NZD) fails Money.InvalidRate
converted() = Money.convert(Money.of(Money.AUD, 500), Money.rate(Money.AUD, Money.NZD, 108, 100))
`),
  },
  {
    id: 'm10-random-ids',
    milestone: 'M10',
    description: 'A function cannot draw a random value without needs Random.',
    expected: { exitCode: 1, ok: false, diagnosticCodes: ['MISSING_EFFECT'], command: 'check', stderr: '',
      diagnosticMessages: ['id omits needs Random'] },
    execute: checkM4(`module Wallet export (id)
id : () -> Text
id() = Random.uuid()
`),
  },
  {
    id: 'm10-structured-log',
    milestone: 'M10',
    description: 'A test reads the level, module and typed fields of an entry, without its sensitive value.',
    expected: { exitCode: 0, ok: true, command: 'verify', stderr: '', diagnosticCodes: [] },
    execute(ctx) {
      ctx.writeFiles({ 'Billing.crk': `module Billing export ()
import Logging (Log, Level(..), Field(..))
test "recorded" do
  Log.write(Info, "a", [IntField("order", 7), Sensitive("card", "4111")])
  Log.write(Debug, "b", [TextField("t", "x"), BoolField("p", true), DecimalField("r", 1.5d)])
  Log.write(Warning, "c", [])
  Log.write(Error, "d", [])
  expect snapshot(Log) == [
    "info Billing \\"a\\" order=7 card=[redacted]",
    "debug Billing \\"b\\" t=\\"x\\" p=true r=\\"1.5\\"",
    "warning Billing \\"c\\"",
    "error Billing \\"d\\""
  ]
end
` })
      return ctx.runCork(['verify', '--json', '--all', '--fresh', 'Billing.crk'])
    },
  },
  {
    id: 'm5-module-cards',
    milestone: 'M5',
    description: 'Billing exposes an Int constant and hides the representation of Money.',
    expected: {
      exitCode: 0, ok: true, diagnosticCodes: [], command: 'card', stderr: '',
      revision: '2223679108b981b6c4bedf6a1476624a3ba243e2187af9237cfcfd2a920cebd5',
      cards: [{
        module: 'Billing',
        facts: {
          interface: [
            { name: 'Money', kind: 'type' },
            { name: 'price', kind: 'constant', type: 'Int', given: [], needs: [], fails: [] },
          ],
          data: { types: [{ name: 'Money', visibility: 'opaque' }], tables: [], views: [] },
          dependencies: { imports: [], uses: [], nested: [] },
          capabilities: { required: [], granted: [] },
        },
        contracts: [], commentary: [],
        omitted: ['Private declarations and modules', 'Hidden type representations',
          'Bodies, provider state and adapter details', 'Verification results', 'Other comments'],
      }],
    },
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
      return ctx.runCork(['card', '--json'])
    },
  },
  ...initializationCycle('implementation', 'Init.crk', {
    'Init.crk': `interface Read(a) do
  read : a -> Int
end
implement Read(Bool) do
  read(_) = x
end
x : Int
x = read(true)
main : () -> Int
main() = x
`,
  }, 7, 'x -> read -> x'),
  ...initializationCycle('provider', 'Prov.crk', {
    'Prov.crk': `service Read do read : () -> Int end
provider local : Read do read() = x end
x : Int
x = with Read = local do Read.read() end
main : () -> Int
main() = x
`,
  }, 3, 'x -> local.read -> x'),
  ...initializationCycle('reinstalled-provider', 'Reinstalled.crk', {
    'Reinstalled.crk': `service A do read : () -> Int end
service B do read : () -> Int end
service C do read : () -> Int end
provider pa : A needs B do read() = B.read() end
provider pb : B needs C do read() = C.read() end
provider safe : C do read() = 42 end
provider bad : C do read() = x end
left : () -> Int needs A
left() = with B = pb, C = bad do fetch() end
right : () -> Int needs A
right() = with B = pb, C = safe do fetch() end
fetch : () -> Int needs A
fetch() = with C = safe do inner() end
inner : () -> Int needs A
inner() = A.read()
x : Int
x = (with A = pa, B = pb, C = safe do left() end) +
    (with A = pa, B = pb, C = bad do right() end)
main : () -> Int
main() = x
`,
  }, 16, 'x -> right -> fetch -> inner -> pa.read -> pb.read -> bad.read -> x'),
  ...initializationCycle('modules', 'App.crk', {
    'Reader.crk': `module Reader export (Read, fetch)
interface Read(a) do
  read : a -> Int
end
fetch : a -> Int given Read(a)
fetch(v) = read(v)
`,
    'App.crk': `module App export (main)
import Reader
type Key do Key end
implement Reader.Read(Key) do
  read(_) = y
end
x : Int
x = Reader.fetch(Key)
y : Int
y = x
main : () -> Int
main() = x
`,
  }, 7, 'App.x -> Reader.fetch -> Reader.read -> App.y -> App.x'),
  {
    id: 'm7a-async-transactions',
    milestone: 'M7a',
    description: 'An asynchronous store commits several tables together and rolls back failures, cancellation and defects.',
    expected: { exitCode: 0, ok: true, diagnosticCodes: [], command: 'test', stderr: '' },
    execute: ctx => ctx.runTests('lang/adapters/adapters.test.mjs', 'asynchronous fake: '),
  },
  {
    id: 'm11-identity-use', milestone: 'M11',
    description: 'Another module can hold a verified identity and read its subject.',
    expected: { exitCode: 0, ok: true, diagnosticCodes: [], command: 'check', stderr: '' },
    execute: checkSignIn(`name : SignIn.Identity -> Text
name(identity) = SignIn.subject(identity)
`),
  },
  signInCase('m11-identity-construct', 'Another module cannot construct a verified identity.', 'PRIVATE_NAME',
    'unknown or private value SignIn.Subject', `forged : SignIn.Identity
forged = SignIn.Subject("ada")
`),
  signInCase('m11-identity-decode', 'A verified identity cannot be decoded from JSON.', 'SOURCE_ERROR',
    'no evidence for Json(SignIn.Identity)', `forged : Maybe(SignIn.Identity)
forged = decode("\\"ada\\"")
`),
  signInCase('m11-identity-json-impl', 'Another module cannot add a JSON implementation for identities.', 'SOURCE_ERROR',
    'implementation must own interface or outer constructor', `implement Json(SignIn.Identity) do
  encode(_) = "x"
  decode(_) = None
end
`),
  signInCase('m11-identity-foreign', 'A foreign function cannot return a verified identity.', 'SOURCE_ERROR',
    'foreign signature requires concrete transparent data', `foreign "host:other" do
  forge : Text -> SignIn.Identity needs Js fails JsError, BadData
end
`),
  signInCase('m11-identity-error-payload', 'An error payload cannot carry a verified identity.', 'SOURCE_ERROR',
    'error payload requires transparent data with Eq', `error Leaked(SignIn.Identity)
`),
  ...[
    ['m10-opaque-not-derived', 'check rejects a decoder for an opaque type that its module did not write.',
      'Vault.Pin', 'module Vault export (Pin)\n  opaque type Pin = { digits: Text }\nend',
      { exitCode: 1, ok: false, diagnosticCodes: ['SOURCE_ERROR'],
        diagnosticMessages: ['no evidence for Json.FromJson(App.Vault.Pin)'] }],
  ].map(([id, description, name, declaration, outcome]) => ({
    id,
    milestone: 'M10',
    description,
    expected: { ...outcome, command: 'check', stderr: '' },
    execute(ctx) {
      ctx.writeFiles({ 'App.crk': `module App export (main)
import Json
${declaration}
load : Text -> Result(List(${name}), Json.Problem)
load(text) = Json.read(text)
main : () -> Int
main() = 0
` })
      return ctx.runCork(['check', '--json', 'App.crk'])
    },
  })),
  {
    id: 'm7b-inline-transaction-defect',
    milestone: 'M7b',
    description: 'A commit defect inside ensure is reported and the racing sibling writes nothing.',
    expected: {
      exitCode: 0, ok: true, diagnosticCodes: ['DEFECT', 'ROWS'], command: 'run', stderr: '',
      diagnosticMessages: ['CrkDefect null', 'undefined undefined'],
    },
    execute(ctx) {
      ctx.writeFiles({ 'App.crk': defectProgram, 'host.mjs': defectHost })
      requireSuccess(ctx.runCork(['build', 'App.crk']), 'build')
      return ctx.runNode('host.mjs')
    },
  },
]
