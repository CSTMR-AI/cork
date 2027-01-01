import type { DatabaseAdapter, DatabaseTransaction, DatabaseValue } from '../../../lang/compiler/runtime.js'
import { normalize } from './internal.ts'

export type TodoId = bigint & { readonly __todoId: unique symbol }

export function todoId(value: bigint): TodoId {
  if (typeof value !== 'bigint' || value <= 0n) throw Error('Invalid ID')
  return value as TodoId
}

const meta = 'Todos.Store.meta'
const todos = 'Todos.Store.todos'
const done = 'Todos.Store.done'
const removed = 'Todos.Store.removed'

function counter(value: DatabaseValue | undefined): bigint {
  if (value === undefined) return 0n
  if (typeof value !== 'bigint' || value < 0n) throw Error('Invalid counter')
  return value
}

export function createStore(db: DatabaseAdapter) {
  function transaction<T>(keys: string[], body: (tx: DatabaseTransaction) => T): T {
    const tx = db.begin(keys)
    try {
      const result = body(tx)
      tx.commit()
      return result
    } catch (error) {
      tx.rollback()
      throw error
    }
  }

  function setup() {
    transaction([meta], tx => {
      const version = tx.version(meta)
      if (version === 0) {
        tx.write(meta, 0n, 0n)
        tx.setVersion(meta, 1)
      } else if (version !== 1) throw Error('Unsupported migration version')
    })
  }

  function add(raw: unknown): TodoId {
    const title = normalize(raw)
    setup()
    return transaction([meta, todos, done, removed], tx => {
      const id = todoId(counter(tx.read(meta, 0n)) + 1n)
      tx.write(meta, 0n, id)
      tx.write(todos, id, title)
      tx.write(done, id, false)
      tx.write(removed, id, false)
      return id
    })
  }

  function mark(id: TodoId, table: typeof done | typeof removed) {
    transaction(table === done ? [removed, done] : [removed], tx => {
      if (tx.read(removed, id) !== false) throw Error('Not found: ' + id)
      tx.write(table, id, true)
    })
  }

  return {
    add,
    complete: (id: TodoId) => mark(id, done),
    remove: (id: TodoId) => mark(id, removed),
    lastId: () => counter(db.read(meta, 0n)),
    active: (id: TodoId) => db.read(removed, id) === false,
    title: (id: TodoId) => db.read(todos, id),
    done: (id: TodoId) => db.read(done, id),
  } as const
}
