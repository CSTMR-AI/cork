// The same adapter with fixed zone rules, so a test does not depend on the
// time zone data of the machine. Only the source of offsets is replaced.
//   fakeOffsets({'Europe/Test':{initial:0,changes:[[Date.UTC(2027,2,28,1),3600]]}})
// Offsets are seconds under a day, and changes are in order and at least four
// days apart. resolve would misread a closer pair.
export function fakeOffsets(zones) {
  for (const [zone,{initial,changes = []}] of Object.entries(zones)) {
    if ([initial,...changes.map(([,offset]) => offset)].some(offset => !(Math.abs(offset) < 86400)))
      throw new TypeError(zone+': every offset must be under a day')
    if (changes.some(([from],i) => i && !(from - changes[i-1][0] >= 4*86400000)))
      throw new TypeError(zone+': changes must be in order and at least four days apart')
  }
  return (zone,instant) => {
    if (!Object.hasOwn(zones,zone)) return
    const {initial,changes = []} = zones[zone]
    return changes.findLast(([from]) => instant >= from)?.[1] ?? initial
  }
}
