// The same adapter with fixed zone rules, so a test does not depend on the
// time zone data of the machine. Only the source of offsets is replaced.
//   fakeOffsets({'Europe/Test':{initial:0,changes:[[Date.UTC(2027,2,28,1),3600]]}})
export function fakeOffsets(zones) {
  return (zone,instant) => {
    if (!Object.hasOwn(zones,zone)) return
    const {initial,changes = []} = zones[zone]
    return changes.findLast(([from]) => instant >= from)?.[1] ?? initial
  }
}
