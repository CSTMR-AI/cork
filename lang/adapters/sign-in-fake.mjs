import { randomUUID } from 'node:crypto'

// A stand-in for tests. It accepts only the tokens it handed out, so it cannot
// be mistaken for verification. Never supply it to an application that serves users.
//   const fake = signInFake()
//   start(supply,{host:{sign_in:fake.host}})
//   app.greet(fake.issue('ada'))
export function signInFake() {
  const tokens = new Map()
  const make = reply => {
    const token = 'fake.token.'+randomUUID()
    tokens.set(token,reply)
    return token
  }
  return {
    issue: subject => make({tag:'Verified',args:[subject]}),
    // `outcome` is an answer name, such as Stale or OtherAudience.
    refuse: outcome => make({tag:outcome,args:[]}),
    host: {
      async verify_token(token,signal) {
        signal.throwIfAborted()
        return tokens.get(token) ?? {tag:token.split('.').length === 3 ? 'Forged' : 'Unacceptable',args:[]}
      }
    }
  }
}
