import type { CryptoKey, JWTVerifyGetKey, KeyObject } from 'jose'
import type { Answer } from './sign-in-answer.mjs'

export type { Answer }

export type Algorithm = 'RS256' | 'RS384' | 'RS512' | 'PS256' | 'PS384' | 'PS512' |
  'ES256' | 'ES384' | 'ES512' | 'EdDSA' | 'Ed25519'
export declare function signIn(options: {
  algorithms: Algorithm[]
  issuer: string
  audience: string
  key: CryptoKey | KeyObject | JWTVerifyGetKey
  clockToleranceSeconds?: number
  now?: () => number
}): { verify_token(token: string, signal: AbortSignal): Promise<Answer> }
