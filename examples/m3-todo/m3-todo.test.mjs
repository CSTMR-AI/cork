import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const root = import.meta.dirname
const cork = join(root, '../../lang/cork')
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')))
delete env.CORK_FEEDBACK_SESSION

function temporary(t) {
  const dir = mkdtempSync(join(tmpdir(), 'm3-todo-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function run(cwd, args, status = 0, store) {
  const result = spawnSync(process.execPath, args, {
    cwd, encoding: 'utf8', env: { ...env, TODO_STORE: store },
  })
  assert.equal(result.status, status, result.stderr + result.stdout)
  if (status === 0) assert.equal(result.stderr, '')
  return status === 0 ? result.stdout : result.stderr
}

async function project(t) {
  const { projectFiles } = await import('./project.mjs')
  const dir = temporary(t)
  function install(fault) {
    for (const [name, text] of Object.entries(projectFiles(fault))) {
      const file = join(dir, name)
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, text)
    }
  }
  install()
  return { dir, install }
}

test('the project checks, verifies Cork examples, builds and runs', async t => {
  const { dir } = await project(t)
  run(dir, [cork, 'check'])
  const report = JSON.parse(run(dir, [cork, 'verify', '--all', '--fresh', '--json']))
  const examples = report.results.flatMap(result => result.checks).filter(check => check.status === 'Passed')
  assert.equal(examples.length, 4)
  run(dir, [cork, 'build'])
  assert.match(run(dir, [cork, 'run']), /Pack lunch/)
})

const faults = [
  ['cycle', 'SOURCE_ERROR', 'import cycle TodoApp -> Todos.Store -> TodoApp'],
  ['write', 'TABLE_OWNERSHIP', 'Todos.Store owns table todos. Only the owner may access it directly. Read through view Todos.Store.todos_view'],
  ['internals', 'SOURCE_ERROR', 'cannot import private module Todos.Internal (owner Todos exports (Store))'],
]

for (const [fault, code, message] of faults) {
  test('seeded fault and recovery: ' + fault, async t => {
    const { dir, install } = await project(t)
    const check = () => JSON.parse(run(dir, [cork, 'check', '--json']))
    assert.equal(check().ok, true)
    install(fault)
    const result = spawnSync(process.execPath, [cork, 'check', '--json'], { cwd: dir, env, encoding: 'utf8' })
    assert.equal(result.status, 1, result.stderr + result.stdout)
    const report = JSON.parse(result.stdout)
    assert.equal(report.ok, false)
    assert.deepEqual(report.diagnostics.map(({ code, message }) => ({ code, message })), [{ code, message }])
    install()
    assert.equal(check().ok, true)
  })
}

test('arch diff reports precisely the retargeted done view', async t => {
  const { dir } = await project(t)
  const git = (...args) => execFileSync('git', args, { cwd: dir, env })
  git('init', '-q')
  git('add', '-A')
  git('-c', 'user.name=Cork Tests', '-c', 'user.email=tests@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'base')
  const file = join(dir, 'src/Todos.crk')
  writeFileSync(file, readFileSync(file, 'utf8').replace('publishes view done_view', 'publishes view done_view from removed'))
  run(dir, [cork, 'check'])
  const diff = JSON.parse(run(dir, [cork, 'arch', 'diff', '--base', 'HEAD', '--json']))
  assert.deepEqual(diff.modules.changed, ['Todos.Store'])
  assert.deepEqual(diff.exports, { added: [], removed: [], changed: ['Todos.Store.done_view'] })
  assert.deepEqual(diff.dependencies, { added: [], removed: [] })
})

test('CLI persists trimmed titles and status across processes and never reuses IDs', t => {
  const dir = temporary(t)
  const store = join(dir, 'tasks.json')
  const cli = (...args) => run(dir, [join(root, 'cli.mjs'), ...args], 0, store)
  assert.equal(cli('list'), '')
  assert.equal(cli('add', '  Pack lunch\t'), '1 [ ] Pack lunch\n')
  assert.equal(cli('add', 'Read'), '2 [ ] Read\n')
  assert.equal(cli('complete', '1'), '1 [x] Pack lunch\n')
  assert.equal(cli('get', '1'), '1 [x] Pack lunch\n')
  assert.equal(cli('list'), '1 [x] Pack lunch\n2 [ ] Read\n')
  assert.equal(cli('remove', '2'), 'Removed 2\n')
  assert.equal(cli('list'), '1 [x] Pack lunch\n')
  assert.equal(cli('add', 'Walk'), '3 [ ] Walk\n')
  assert.equal(cli('--store', join(dir, 'other.json'), 'list'), '')
  for (const command of ['get', 'complete', 'remove']) {
    assert.equal(run(dir, [join(root, 'cli.mjs'), command, '2'], 1, store), 'Not found: 2\n')
  }
})

test('CLI rejects empty, blank and overlong titles and invalid IDs without writing a store', t => {
  const dir = temporary(t)
  const store = join(dir, 'tasks.json')
  const cli = (...args) => run(dir, [join(root, 'cli.mjs'), '--store', store, ...args], 1)
  for (const title of ['', ' \t\n', 'x'.repeat(81)]) assert.match(cli('add', title), /Invalid title/)
  assert.match(cli('get', '1.5'), /Invalid ID/)
  assert.equal(cli('get', '99'), 'Not found: 99\n')
  assert.equal(existsSync(store), false)
})

test('documented demo uses a fresh store and prints the transcript', t => {
  const dir = temporary(t)
  const store = join(dir, 'untouched.json')
  const output = run(dir, [join(root, 'demo.mjs')], 0, store)
  assert.equal(output, '1 [ ] Pack lunch\n2 [ ] Buy milk\n1 [x] Pack lunch\nRemoved 2\n1 [x] Pack lunch\n')
  assert.ok(readFileSync(join(root, 'README.md'), 'utf8').includes(output))
  assert.equal(existsSync(store), false)
})

test('JSON adapter stages rows and versions, preserves bigint and rejects stale commits', async t => {
  const { fileStore } = await import('./file-store.mjs')
  const path = join(temporary(t), 'tasks.json')
  const db = fileStore(path)
  const id = 2n ** 80n
  db.write('A', id, '123')
  const tx = db.begin(['A', 'B'])
  assert.equal(tx.version('A'), 0)
  tx.setVersion('A', 1)
  tx.write('A', id, '456')
  tx.write('B', -1n, id)
  assert.equal(tx.read('B', -1n), id)
  assert.equal(db.read('A', id), '123')
  assert.throws(() => tx.read('C', 0n))
  tx.commit()
  assert.equal(fileStore(path).read('B', -1n), id)
  const stale = db.begin(['A', 'B'])
  assert.equal(stale.version('A'), 1)
  stale.setVersion('A', 2)
  stale.write('B', -1n, 0n)
  fileStore(path).write('A', id, '789')
  assert.throws(() => stale.commit(), /conflict/)
  stale.rollback()
  const reopened = fileStore(path)
  assert.equal(reopened.read('A', id), '789')
  assert.equal(reopened.read('B', -1n), id)
  assert.equal(reopened.begin(['A']).version('A'), 1)
})

test('compiled add rolls back all four writes on a failed commit and can retry', async t => {
  const { dir } = await project(t)
  const { fileStore } = await import('./file-store.mjs')
  run(dir, [cork, 'build'])
  const load = name => import(pathToFileURL(join(dir, 'build', name + '.js')))
  const { start } = await load('TodoApp')
  const { database, unwrap } = await load('crk_runtime')
  const path = join(dir, 'tasks.json')
  const db = fileStore(path)
  let rolledBack = false
  const app = await start({ Database: database({
    ...db,
    begin(keys) {
      const tx = db.begin(keys)
      if (keys.length === 1 || rolledBack) return tx
      return {
        ...tx,
        commit() {
          assert.equal(tx.read('Todos.Store.meta', 0n), 1n)
          assert.equal(tx.read('Todos.Store.todos', 1n), 'Read')
          assert.equal(tx.read('Todos.Store.done', 1n), false)
          assert.equal(tx.read('Todos.Store.removed', 1n), false)
          throw Error('commit failed')
        },
        rollback() { tx.rollback(); rolledBack = true },
      }
    },
  }) })
  t.after(() => app.stop())
  await assert.rejects(app.add('Read'), /commit failed/)
  assert.ok(rolledBack)
  const disk = fileStore(path)
  assert.equal(disk.read('Todos.Store.meta', 0n), 0n)
  for (const name of ['todos', 'done', 'removed']) assert.equal(disk.read('Todos.Store.' + name, 1n), undefined)
  assert.equal(unwrap(await app.add('Retry')), 1n)
})

test('malformed JSON stores are rejected before any replacement', async t => {
  const { fileStore } = await import('./file-store.mjs')
  const path = join(temporary(t), 'data.json')
  for (const contents of ['{', '[]', '{"A":{"version":-1,"rows":{}}}', '{"A":{"version":0,"rows":{"1":123}}}']) {
    writeFileSync(path, contents)
    assert.throws(() => fileStore(path))
    assert.equal(readFileSync(path, 'utf8'), contents)
  }
})

test('the two implementations share rows, migration state and the title limit', async t => {
  const { createApp } = await import('./ts-baseline/app.ts')
  const { fileStore } = await import('./file-store.mjs')
  const dir = temporary(t)
  const path = join(dir, 'tasks.json')
  const title = '🌱'.repeat(80)
  const cli = (...args) => run(dir, [join(root, 'cli.mjs'), ...args], 0, path)
  assert.equal(cli('add', ' ' + title), '1 [ ] ' + title + '\n')
  const db = fileStore(path)
  const app = createApp(db)
  assert.deepEqual(app.list(), [{ id: 1n, title, done: false }])
  const id = app.add('Read')
  app.complete(id)
  assert.equal(cli('get', '2'), '2 [x] Read\n')
  assert.equal(cli('add', 'Walk'), '3 [ ] Walk\n')
})
