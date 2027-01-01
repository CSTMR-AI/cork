import type { DatabaseAdapter } from '../../../lang/compiler/runtime.js'
import { createStore, todoId, type TodoId } from './store.ts'

export type Todo = Readonly<{ id: TodoId, title: string, done: boolean }>

export function parseId(input: string): TodoId {
  if (typeof input !== 'string' || !/^[1-9][0-9]*$/.test(input)) throw Error('Invalid ID')
  return todoId(BigInt(input))
}

export function createApp(db: DatabaseAdapter) {
  const store = createStore(db)

  function get(id: TodoId): Todo | undefined {
    if (!store.active(id)) return undefined
    const title = store.title(id)
    const done = store.done(id)
    if (typeof title !== 'string' || typeof done !== 'boolean') throw Error('Invalid row')
    return { id, title, done }
  }

  function list(): Todo[] {
    const last = store.lastId()
    const items: Todo[] = []
    for (let i = 1n; i <= last; i++) {
      const item = get(todoId(i))
      if (item) items.push(item)
    }
    return items
  }

  return {
    add: store.add,
    complete: (id: TodoId) => store.complete(id),
    remove: store.remove,
    get,
    list,
  }
}
