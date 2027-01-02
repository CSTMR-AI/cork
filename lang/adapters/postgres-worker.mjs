// A separate application process for postgres.integration.mjs. The parent
// controls each step over IPC so that the two processes always overlap.
import { once } from 'node:events'
import { intercept, loadLedger } from './conformance.mjs'
import { drivers } from './postgres-drivers.mjs'

const [dir,schema,mode,driver] = process.argv.slice(2)
const client = drivers[driver].open(process.env.CORK_POSTGRES_URL,{name:schema})
const store = client.store({schema})
const {runtime,program} = await loadLedger(dir)
async function pause(step) {
  process.send(step)
  await once(process,'message')
}
let versions = 0
const adapter = intercept(store,{
  async version(next) { const value = await next(); if (mode === 'migrate') await pause('version'); return value },
  transaction:{
    async read(next) { const value = await next(); if (mode === 'bump') await pause('read'); return value },
    async write(next) { await next(); if (mode === 'interrupt') await pause('write') },
    setVersion(next) { versions++; return next() }
  }
})
const app = await program.start({Database:runtime.asyncDatabase(adapter),Clock:runtime.real_clock})
const result = mode === 'bump' ? await app.bump(1) : await app.setup()
await app.stop()
await client.end()
process.send({result:JSON.stringify(result,(_,v) => typeof v === 'bigint' ? Number(v) : v),versions})
process.disconnect()
