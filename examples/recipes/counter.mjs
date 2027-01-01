import { start, memory } from './build/Counter.js'
import { unwrap } from './build/crk_runtime.js'

export async function counterStore() {
  const app = await start({CounterState:memory})
  let count = unwrap(await app.current())
  const listeners = new Set()
  return {
    getSnapshot:()=>count,
    subscribe(listener) {
      listeners.add(listener)
      return ()=>listeners.delete(listener)
    },
    async increment() {
      count = unwrap(await app.increment())
      for (const listener of listeners) listener()
    },
    stop:app.stop
  }
}
