// Stand-in for the generated runtime in worker fault tests. The value "block"
// keeps the worker thread busy for 250 ms. {"gate":FILE} holds it until FILE exists.
import {existsSync} from 'node:fs'
const pause=ms=>Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms)
export function hold(value) {
  if (value.includes('block')) pause(250)
  for (const {gate} of value) while (gate && !existsSync(gate)) pause(5)
  return value
}
export function batchPageCollector() {
  const rows=[]
  return {
    append(text) { rows.push(...hold(JSON.parse(text))) },
    appendRows(lines) { rows.push(...hold(lines.map(line=>JSON.parse(line)))) },
    finish() { return ()=>rows }
  }
}
