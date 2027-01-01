import { createElement, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import { counterStore } from './counter.mjs'

const store = await counterStore()
function Counter() {
  const count = useSyncExternalStore(store.subscribe,store.getSnapshot)
  return createElement('button',{onClick:store.increment},'Count '+count)
}

const root = createRoot(document.getElementById('counter'))
root.render(createElement(Counter))
window.addEventListener('pagehide',async event=>{
  if (event.persisted) return
  root.unmount()
  await store.stop()
})
