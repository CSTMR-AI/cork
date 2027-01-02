import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { build } from '../compiler/build.mjs'

test('the host provider maps every answer to a declared result',async t => {
  const dir = mkdtempSync(join(tmpdir(),'cork-sign-in-'))
  t.after(() => rmSync(dir,{recursive:true,force:true}))
  writeFileSync(join(dir,'Client.crk'),`module Client export (who)
import SignIn (Tokens, subject, TokenExpired, BadSignature, UnsignedToken, WrongIssuer, WrongAudience, RefusedAlgorithm, InvalidToken, SignInFailure)
who : Text -> Text needs Tokens fails TokenExpired, BadSignature, UnsignedToken, WrongIssuer, WrongAudience, RefusedAlgorithm, InvalidToken, SignInFailure
who(token) = subject(Tokens.verify(token))
`)
  build(join(dir,'Client.crk'))
  const load = name => import(pathToFileURL(join(dir,'out',name)))
  const [{start},{host_tokens},{real_js}] = await Promise.all(['Client.js','SignIn.js','crk_runtime.js'].map(load))
  let answer
  const tokens = []
  const verify_token = (...args) => {
    assert.ok(args.at(-1) instanceof AbortSignal)
    tokens.push(args[0])
    return answer()
  }
  const app = await start({Tokens:host_tokens,Js:real_js},{host:{sign_in:{verify_token}}})
  t.after(() => app.stop())
  const variant = (tag,...args) => ({tag,args})
  const failed = (tag,...args) => ({tag:'Err',args:[variant(tag,...args)]})
  for (const [reply,result] of [
    [() => variant('Verified','ada'),{tag:'Ok',args:['ada']}],
    [() => variant('Stale'),failed('TokenExpired')],
    [() => variant('Forged'),failed('BadSignature')],
    [() => variant('NoSignature'),failed('UnsignedToken')],
    [() => variant('OtherIssuer'),failed('WrongIssuer')],
    [() => variant('OtherAudience'),failed('WrongAudience')],
    [() => variant('OtherAlgorithm'),failed('RefusedAlgorithm')],
    [() => variant('Unacceptable'),failed('InvalidToken')],
    [() => variant('NoKeys'),failed('SignInFailure','sign-in keys unavailable')],
    // A broken host verifies nobody and its message is not repeated.
    [() => { throw new Error('secret') },failed('SignInFailure','sign-in adapter failed')],
    [() => variant('Verified'),failed('SignInFailure','sign-in adapter returned invalid data')],
    [() => 'ada',failed('SignInFailure','sign-in adapter returned invalid data')]
  ]) {
    answer = reply
    assert.deepEqual(await app.who('token'),result)
    assert.equal(tokens.pop(),'token')
  }
})
