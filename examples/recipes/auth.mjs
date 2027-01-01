import { jwtVerify } from 'jose'
import { start } from './build/Identity.js'
import { real_js, unwrap, withApp } from './build/crk_runtime.js'

export function authenticate(publicKey,token) {
  const auth = {
    async subject(token,signal) {
      signal.throwIfAborted()
      const {payload} = await jwtVerify(token,publicKey,{
        algorithms:['ES256'], issuer:'https://issuer.example', audience:'cards',
        requiredClaims:['exp','sub']
      })
      if (typeof payload.sub!=='string' || !payload.sub.trim()) throw new Error('Missing subject')
      return payload.sub
    }
  }
  return withApp(start({Js:real_js},{host:{auth}}),async app=>unwrap(await app.welcome(token)))
}
