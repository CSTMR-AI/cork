// Source-sized collections can exceed the engine's call argument limit.
export function appendAll(target,items) {
  for (const item of items) target.push(item)
}
