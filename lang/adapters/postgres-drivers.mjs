// The PostgreSQL drivers under test. Both open the same kind of handle.
import pg from 'pg'
import postgres from 'postgres'
import { pgStore } from './pg.mjs'
import { postgresStore } from './postgres.mjs'

export const drivers = {
  pg:{
    open(url,{name,max = 2}) {
      const pool = new pg.Pool({connectionString:url,application_name:name,max})
      // An idle connection that drops emits here. The pool replaces it.
      pool.on('error',() => {})
      return {
        store:options => pgStore(pool,options),
        idle:() => pool.totalCount === pool.idleCount && pool.waitingCount === 0,
        async hold() { const client = await pool.connect(); return () => client.release() },
        // Report each statement with the connection that carries it.
        spy(report) {
          pool.on('acquire',client => {
            if (client.spied) return
            client.spied = true
            const query = client.query
            client.query = function (config,...rest) {
              report({connection:client,...config})
              return query.call(this,config,...rest)
            }
          })
        },
        end:() => pool.end()
      }
    },
    make:pgStore
  },
  postgres:{
    open(url,{name,max = 2,...options}) {
      const sql = postgres(url,{max,onnotice:false,...options,connection:{application_name:name}})
      return {
        store:options => postgresStore(sql,options),
        idle:() => sql.stats.connections === sql.stats.idle && sql.stats.opening+sql.stats.leased+sql.stats.waiting === 0,
        waiting:() => sql.stats.waiting,
        async hold() { const reserved = await sql.reserve(); return () => reserved.release() },
        spy(report) {
          const reserve = sql.reserve
          sql.reserve = () => {
            const waiting = reserve()
            waiting.then(connection => {
              const unsafe = connection.unsafe
              connection.unsafe = (text,values) => { report({connection,text,values}); return unsafe(text,values) }
            },() => {})
            return waiting
          }
        },
        end:() => sql.end({timeout:5})
      }
    },
    make:postgresStore
  }
}
