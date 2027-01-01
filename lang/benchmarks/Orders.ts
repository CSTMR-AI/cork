export function positive(xs: readonly bigint[]): bigint {
  return xs.reduce((total, x) => x > 0n ? total + x : total, 0n)
}

export function ordered(xs: readonly bigint[]): bigint[] {
  return [...xs].sort((a, b) => a < b ? -1 : a > b ? 1 : 0)
}
