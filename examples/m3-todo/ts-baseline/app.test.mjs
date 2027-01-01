import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileStore } from '../file-store.mjs'
import { createApp, parseId } from './app.ts'

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'todo-ts-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return fileStore(join(dir, 'tasks.json'))
}

test('baseline validates inputs before writing and lists active tasks in ID order', t => {
  const db = fixture(t)
  const app = createApp(db)
  for (const value of ['', ' \t', 'x'.repeat(81), 42]) assert.throws(() => app.add(value))
  assert.equal(db.read('Todos.Store.meta', 0n), undefined)
  for (const id of ['0', '-1', '1.5', '']) assert.throws(() => parseId(id))
  const first = app.add('  Pack lunch ')
  const second = app.add('Read')
  assert.equal(first, parseId('1'))
  assert.equal(second, parseId('2'))
  app.complete(first)
  assert.deepEqual(app.get(first), { id: 1n, title: 'Pack lunch', done: true })
  app.remove(second)
  assert.equal(app.get(second), undefined)
  assert.throws(() => app.complete(second))
  assert.throws(() => app.remove(second))
  assert.equal(app.add('Walk'), 3n)
  assert.deepEqual(createApp(db).list(), [app.get(first), app.get(parseId('3'))])
})

test('baseline aborts a failed multi-table commit', t => {
  const db = fixture(t)
  const app = createApp({ ...db, begin(keys) {
    const tx = db.begin(keys)
    if (keys.length > 1) tx.commit = () => { throw Error('commit failed') }
    return tx
  } })
  assert.throws(() => app.add('Read'), /commit failed/)
  assert.deepEqual(createApp(db).list(), [])
  assert.equal(createApp(db).add('Retry'), 1n)
})
