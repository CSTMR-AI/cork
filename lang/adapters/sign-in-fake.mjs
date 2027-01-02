import { randomUUID } from 'node:crypto'
import { answer, refusals, subjectAnswer } from './sign-in-answer.mjs'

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
    // A subject the adapter would refuse is Unacceptable here too.
    issue: subject => make(subjectAnswer(subject)),
    // `outcome` is an answer name, such as Stale or OtherAudience.
    refuse(outcome) {
      if (!refusals.includes(outcome)) throw new TypeError('refuse takes one of '+refusals.join(', '))
      return make(answer(outcome))
    },
    host: {
      async verify_token(token,signal) {
        signal.throwIfAborted()
        return tokens.get(token) ?? answer(token.split('.').length === 3 ? 'Forged' : 'Unacceptable')
      }
    }
  }
}
