import type { Answer } from './sign-in.mjs'

export declare function signInFake(): {
  issue(subject: string): string
  refuse(outcome: Exclude<Answer['tag'], 'Verified' | 'NoKeys'>): string
  host: { verify_token(token: string, signal: AbortSignal): Promise<Answer> }
}
