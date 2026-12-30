// Intersect each sequential request with the observed heartbeat interval.
// Host scheduler and GC measurements can overlap these wall-clock stages.
export function overlap(at,gap,messages) {
  const keys=['transfer','worker','delivery','reconstruction']
  const totals={transfer:0,worker:0,delivery:0,reconstruction:0}
  let last=-Infinity
  for(const stamps of messages) {
    if(stamps.length!==5) throw Error('expected five message timestamps')
    for(const [i,t] of stamps.entries()) {
      if(!Number.isFinite(t)||t<last) throw Error('invalid message chronology')
      if(i) totals[keys[i-1]]+=Math.max(0,Math.min(at+gap,t)-Math.max(at,last))
      last=t
    }
  }
  return totals
}
