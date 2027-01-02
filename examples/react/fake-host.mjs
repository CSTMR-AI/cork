// A stock adapter that the caller answers by hand. It records each abort signal
// and can still answer afterwards, like a host that ignores cancellation.
export function fakeStock() {
  const calls = [], waiting = []
  return {
    calls,
    called:()=>calls.length?Promise.resolve():new Promise(resolve=>waiting.push(resolve)),
    find:(code,signal)=>new Promise((answer,reject)=>{
      calls.push({code,signal,answer,reject})
      waiting.splice(0).forEach(resolve=>resolve())
    })
  }
}
