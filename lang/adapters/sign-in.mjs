import { decodeProtectedHeader, errors, jwtVerify } from 'jose'

// Public-key algorithms only, so a public key can never be used as a shared secret.
const supported = ['RS256','RS384','RS512','PS256','PS384','PS512','ES256','ES384','ES512','EdDSA','Ed25519']
const answer = (tag,...args) => ({tag,args})
const text = value => typeof value === 'string' && value.length > 0

// A host callback group for SignIn. `key` is a public key or a jose key resolver
// such as createRemoteJWKSet(url).
export function signIn({algorithms,issuer,audience,key,clockToleranceSeconds = 0,now} = {}) {
  if (!Array.isArray(algorithms) || !algorithms.length || !algorithms.every(a => supported.includes(a)))
    throw new TypeError('algorithms must list one or more of '+supported.join(', '))
  if (!text(issuer) || !text(audience)) throw new TypeError('issuer and audience are required')
  if (typeof key !== 'function' && key?.type !== 'public')
    throw new TypeError('key must be a public key or a key resolver')
  if (!Number.isInteger(clockToleranceSeconds) || clockToleranceSeconds < 0 || clockToleranceSeconds > 300)
    throw new TypeError('clockToleranceSeconds must be a whole number from 0 to 300')
  const allowed = [...algorithms]

  async function verify(token) {
    if (token.length > 16384) return answer('Unacceptable')
    const parts = token.split('.')
    if (parts.length !== 3) return answer('Unacceptable')
    let algorithm
    try { algorithm = decodeProtectedHeader(token).alg } catch { return answer('Unacceptable') }
    if (!text(algorithm)) return answer('Unacceptable')
    if (algorithm.toLowerCase() === 'none' || !parts[2]) return answer('NoSignature')
    if (!allowed.includes(algorithm)) return answer('OtherAlgorithm')
    try {
      // jose checks the signature before it reads any claim.
      const {payload} = await jwtVerify(token,key,{algorithms:allowed,issuer,audience,
        requiredClaims:['exp','sub'],clockTolerance:clockToleranceSeconds,currentDate:now && new Date(now())})
      const {sub} = payload
      if (typeof sub !== 'string' || !sub.trim() || !sub.isWellFormed() || Buffer.byteLength(sub) > 1024)
        return answer('Unacceptable')
      return answer('Verified',sub)
    } catch (e) {
      return answer(refusal(e,typeof key === 'function'))
    }
  }

  return {
    async verify_token(token,signal) {
      signal.throwIfAborted()
      // A key fetch cannot be recalled, but the caller need not wait for it.
      let stop
      const cancelled = new Promise((_,reject) => {
        stop = () => reject(signal.reason)
        signal.addEventListener('abort',stop,{once:true})
      })
      try { return await Promise.race([verify(token),cancelled]) }
      finally { signal.removeEventListener('abort',stop) }
    }
  }
}

// Anything unrecognised means that no key could be used. It verifies nobody.
function refusal(e,resolved) {
  if (e instanceof errors.JWSSignatureVerificationFailed || e instanceof errors.JWKSNoMatchingKey) return 'Forged'
  if (e instanceof errors.JWTExpired) return 'Stale'
  if (e instanceof errors.JWTClaimValidationFailed)
    return e.claim === 'iss' ? 'OtherIssuer' : e.claim === 'aud' ? 'OtherAudience' : 'Unacceptable'
  if (e instanceof errors.JWSInvalid || e instanceof errors.JWTInvalid ||
    e instanceof errors.JOSENotSupported || e instanceof errors.JWKSMultipleMatchingKeys) return 'Unacceptable'
  // jose raises TypeError when the configured key cannot check this algorithm.
  if (e instanceof TypeError && !resolved) return 'Forged'
  return 'NoKeys'
}
