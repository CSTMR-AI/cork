// A separate application process for postgres.integration.mjs. The parent
// controls each step over IPC so that the two processes always overlap.
import { once } from 'node:events'
import pg from 'pg'
import { intercept, loadLedger } from './conformance.mjs'
import { pgStore } from './pg.mjs'

const [dir,schema,mode] = process.argv.slice(2)
const pool = new pg.Pool({connectionString:process.env.CORK_POSTGRES_URL,max:2})
const store = pgStore(pool,{schema})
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
await pool.end()
process.send({result:JSON.stringify(result,(_,v) => typeof v === 'bigint' ? Number(v) : v),versions})
process.disconnect()
