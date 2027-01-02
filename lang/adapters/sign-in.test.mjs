import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { SignJWT, UnsecuredJWT, generateKeyPair, createLocalJWKSet, exportJWK } from 'jose'
import { build } from '../compiler/build.mjs'
import { signIn } from './sign-in.mjs'
import { signInFake } from './sign-in-fake.mjs'

const issuer = 'https://issuer.example', audience = 'cards'
const now = Date.UTC(2027,0,2), seconds = now/1000
const ours = await generateKeyPair('ES256'), theirs = await generateKeyPair('ES256')
const rsa = await generateKeyPair('RS256')
const signal = new AbortController().signal
const answer = (tag,...args) => ({tag,args})
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')

function signed(claims = {},{key = ours.privateKey,header = {alg:'ES256'}} = {}) {
  const all = {iss:issuer,aud:audience,sub:'ada',exp:seconds+60,...claims}
  for (const [name,value] of Object.entries(all)) if (value === undefined) delete all[name]
  return new SignJWT(all).setProtectedHeader(header).sign(key)
}
const adapter = (options = {}) => signIn({algorithms:['ES256'],issuer,audience,key:ours.publicKey,now:() => now,...options})

// The adapter and the fake answer the same contract.
const keys = async ({kid}) => {
  if (kid === 'down') throw new TypeError('fetch failed')
  return ours.publicKey
}
const real = () => ({host:adapter({key:keys}),blank:() => signed({sub:' '}),
  noKeys:() => signed({},{header:{alg:'ES256',kid:'down'}}),valid:() => signed(),expired:() => signed({exp:seconds-1}),
  forged:() => signed({},{key:theirs.privateKey}),
  unsigned:() => new UnsecuredJWT({iss:issuer,aud:audience,sub:'ada',exp:seconds+60}).encode(),
  otherIssuer:() => signed({iss:'https://other.example'}),otherAudience:() => signed({aud:'other'}),
  otherAlgorithm:() => signed({},{key:rsa.privateKey,header:{alg:'RS256'}}),malformed:() => 'not a token'})
const fake = () => {
  const made = signInFake()
  return {host:made.host,blank:() => made.issue(' '),noKeys:() => made.refuse('NoKeys'),valid:() => made.issue('ada'),expired:() => made.refuse('Stale'),
    forged:() => made.refuse('Forged'),unsigned:() => made.refuse('NoSignature'),
    otherIssuer:() => made.refuse('OtherIssuer'),otherAudience:() => made.refuse('OtherAudience'),
    otherAlgorithm:() => made.refuse('OtherAlgorithm'),malformed:() => 'not a token'}
}

for (const [title,name,expected] of [
  ['accepts a valid token','valid',answer('Verified','ada')],
  ['rejects an expired token','expired',answer('Stale')],
  ['rejects a wrongly signed token','forged',answer('Forged')],
  ['rejects an unsigned token','unsigned',answer('NoSignature')],
  ['rejects a token from another issuer','otherIssuer',answer('OtherIssuer')],
  ['rejects a token for another audience','otherAudience',answer('OtherAudience')],
  ['rejects an algorithm outside the allowlist','otherAlgorithm',answer('OtherAlgorithm')],
  ['rejects a malformed token','malformed',answer('Unacceptable')],
  ['rejects a blank subject','blank',answer('Unacceptable')],
  ['reports an unavailable key service','noKeys',answer('NoKeys')]
]) for (const [kind,make] of [['jose',real],['fake',fake]]) {
  test(kind+' '+title,async () => {
    const fixture = make()
    assert.deepEqual(await fixture.host.verify_token(await fixture[name](),signal),expected)
  })
}

test('rejects altered and unsigned variations',async () => {
  const [header,,signature] = (await signed()).split('.')
  const altered = [header,encode({iss:issuer,aud:audience,sub:'admin',exp:seconds+60}),signature].join('.')
  assert.deepEqual(await adapter().verify_token(altered,signal),answer('Forged'))
  const body = encode({iss:issuer,aud:audience,sub:'ada',exp:seconds+60})
  for (const token of [`${header}.${body}.`,`${encode({alg:'none'})}.${body}.AAAA`,
    `${encode({alg:'None'})}.${body}.`])
    assert.deepEqual(await adapter().verify_token(token,signal),answer('NoSignature'),token)
})

test('reports claims only for a genuine signature',async () => {
  const token = await signed({exp:seconds-1,iss:'https://other.example'},{key:theirs.privateKey})
  assert.deepEqual(await adapter().verify_token(token,signal),answer('Forged'))
})

test('rejects incomplete and malformed tokens',async () => {
  const host = adapter()
  for (const claims of [{exp:undefined},{sub:undefined},{sub:' '},{sub:7},{sub:'a'.repeat(1025)},
    {exp:'later'},{nbf:seconds+60}])
    assert.deepEqual(await host.verify_token(await signed(claims),signal),answer('Unacceptable'),JSON.stringify(claims))
  assert.deepEqual(await host.verify_token(await signed({iss:undefined}),signal),answer('OtherIssuer'))
  assert.deepEqual(await host.verify_token(await signed({aud:undefined}),signal),answer('OtherAudience'))
  for (const token of ['','a.b','a.b.c.d.e','!.!.!','x'.repeat(16385)])
    assert.deepEqual(await host.verify_token(token,signal),answer('Unacceptable'))
})

test('applies the clock tolerance only when asked',async () => {
  const token = await signed({exp:seconds-30})
  assert.deepEqual(await adapter().verify_token(token,signal),answer('Stale'))
  assert.deepEqual(await adapter({clockToleranceSeconds:60}).verify_token(token,signal),answer('Verified','ada'))
})

test('takes keys from a key set and separates a missing key from a missing key service',async () => {
  const key = createLocalJWKSet({keys:[{...await exportJWK(ours.publicKey),kid:'one',alg:'ES256'}]})
  const host = adapter({key})
  const header = kid => ({header:{alg:'ES256',kid}})
  assert.deepEqual(await host.verify_token(await signed({},header('one')),signal),answer('Verified','ada'))
  assert.deepEqual(await host.verify_token(await signed({},header('two')),signal),answer('Forged'))
  const down = adapter({key:async () => { throw new TypeError('fetch failed https://secret.example') }})
  assert.deepEqual(await down.verify_token(await signed(),signal),answer('NoKeys'))
})

test('treats a key of another type as a wrong signature',async () => {
  const host = adapter({algorithms:['ES256','RS256']})
  const token = await signed({},{key:rsa.privateKey,header:{alg:'RS256'}})
  assert.deepEqual(await host.verify_token(token,signal),answer('Forged'))
})

test('stops waiting when cancelled',async () => {
  const control = new AbortController()
  const host = adapter({key:() => new Promise(() => {})})
  const waiting = host.verify_token(await signed(),control.signal)
  control.abort()
  await assert.rejects(waiting,{name:'AbortError'})
})

test('refuses an unsafe configuration',() => {
  for (const options of [
    {algorithms:undefined},{algorithms:[]},{algorithms:['none']},{algorithms:['HS256']},
    {algorithms:['ES256','HS256']},{algorithms:'ES256'},{issuer:undefined},{issuer:''},
    {audience:undefined},{audience:''},{key:undefined},{key:new Uint8Array(32)},{key:ours.privateKey},
    {clockToleranceSeconds:-1},{clockToleranceSeconds:3600}
  ]) assert.throws(() => adapter(options),TypeError,String(Object.keys(options)))
})

test('the fake issues identities for tests',async () => {
  const made = signInFake()
  assert.deepEqual(await made.host.verify_token(made.issue('grace'),signal),answer('Verified','grace'))
  assert.deepEqual(await made.host.verify_token(await signed(),signal),answer('Forged'))
  assert.deepEqual(await signInFake().host.verify_token(made.issue('ada'),signal),answer('Forged'))
})

test('the fake refuses only with an outcome of the contract',() => {
  for (const outcome of ['Verified','stale','',undefined])
    assert.throws(() => signInFake().refuse(outcome),TypeError,String(outcome))
})

test('a Cork program receives the subject or a typed failure',async t => {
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
  const app = await start({Tokens:host_tokens,Js:real_js},{host:{sign_in:adapter()}})
  t.after(() => app.stop())
  assert.deepEqual(await app.who(await signed()),{tag:'Ok',args:['ada']})
  assert.deepEqual(await app.who(await signed({aud:'other'})),{tag:'Err',args:[{tag:'WrongAudience',args:[]}]})
})
