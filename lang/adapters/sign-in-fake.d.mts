import type { Answer } from './sign-in-answer.mjs'

export declare function signInFake(): {
  issue(subject: string): string
  refuse(outcome: Exclude<Answer['tag'], 'Verified'>): string
  host: { verify_token(token: string, signal: AbortSignal): Promise<Answer> }
}
