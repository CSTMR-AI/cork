// A payment provider that moves money once for each key.
import type { Provider } from '../ports.ts'

export function memoryProvider(pause: () => Promise<void>): Provider & {
  readonly calls: readonly { readonly key: string; readonly amount: number }[]
  snapshot: () => Record<string, number>
  // The money moves and the caller never learns it.
  stopAfterNextMove: () => void
} {
  const moved = new Map<string, number>()
  const calls: { key: string; amount: number }[] = []
  let stopping = false
  return {
    calls,
    refund: async ({ key, amount }) => {
      calls.push({ key, amount })
      // A real provider answers later, which lets other requests run.
      await pause()
      if (!moved.has(key)) moved.set(key, amount)
      if (stopping) {
        stopping = false
        throw new Error('stopped after the provider')
      }
    },
    stopAfterNextMove: () => { stopping = true },
    snapshot: () => Object.fromEntries(moved),
  }
}
