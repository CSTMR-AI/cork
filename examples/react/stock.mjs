// The only caller of the Cork application. It turns results into view state.
import { memory, start } from './build/Stock.js'
import { CrkCancelled, CrkStopped, fromNullable, real_js, unwrap } from './build/crk_runtime.js'

const fault = (code,name)=>{
  console.error('Stock lookup failed: '+name)
  return {kind:'fault',code}
}

export async function startStock(find) {
  const app = await start({Js:real_js,StockState:memory},{host:{stock:{
    find:async (code,signal)=>fromNullable(await find(code,signal))
  }}})
  return {
    async lookup(code) {
      try {
        const result = await app.lookup(code)
        if (result.tag==='Ok') return {kind:'success',item:result.args[0]}
        const {tag} = result.args[0]
        return tag==='UnknownItem'?{kind:'unknown',code}:fault(code,tag)
      } catch (error) {
        if (error instanceof CrkCancelled || error instanceof CrkStopped) return {kind:'cancelled'}
        return fault(code,error.name)
      }
    },
    recent:async ()=>unwrap(await app.recent()),
    stop:app.stop
  }
}
