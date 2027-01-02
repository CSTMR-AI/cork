// Shows that the type checker and lint rules refuse the shortcuts they exist for.
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { ESLint } from 'eslint'
const here = import.meta.dirname+'/'
const added = new Set()
after(() => { for (const file of added) rmSync(here+file,{force:true}) })
const add = (file,source) => { writeFileSync(here+file,source,{flag:'wx'}); added.add(file) }
function typecheck(source,message) {
  add('src/zz_probe.ts',source)
  try {
    const result = spawnSync(process.execPath,['node_modules/typescript/bin/tsc'],
      {cwd:here,encoding:'utf8',timeout:120000})
    assert.notEqual(result.status,0,'accepted: '+source)
    assert.match(result.stdout,message)
  } finally { rmSync(here+'src/zz_probe.ts') }
}
// Lints each source as if it were that file.
const eslint = new ESLint({cwd:here})
async function refuses(file,sources,rule = 'refund/boundaries') {
  for (const source of sources) {
    const [{messages}] = await eslint.lintText(source+'\n',{filePath:here+file})
    assert.ok(messages.some(message => rule === 'restricted' ? message.ruleId?.startsWith('no-restricted') : message.ruleId === rule),
      file+' accepted: '+source.slice(-100))
  }
}
const approval = "import type { ApprovedRefund } from './policy.ts'\n"+
  "import type { OrderTransactions } from './ports.ts'\n"
const early = 'export const early = (o: OrderTransactions, r: ApprovedRefund): Promise<void> => '
test('a number is not an amount, and an approval is neither any object nor a moved refund',() => {
  typecheck("import type { Amount } from './values.ts'\nexport const amount: Amount = 5\n",
    /not assignable to type 'Amount'/)
  typecheck(approval+"import type { RefundRequest } from './values.ts'\n"+
    "export const forge = (r: RefundRequest): ApprovedRefund => ({ key: r.key, amount: r.amount })\n",
    /#key|#amount|missing/)
  for (const name of ['ApprovedRefund','MovedRefund'])
    typecheck("import { "+name+" } from './policy.ts'\nexport const made = "+name+"\n",
      /exported using 'export type'/)
  typecheck(approval+early+'o.add(r)\n',/not assignable to parameter of type 'MovedRefund'/)
  typecheck(approval+"import { moved } from './policy.ts'\n"+early+'o.add(moved(r))\n',/has no exported member/)
})
// Appends each line to the real file, so that it is the only thing wrong.
const extended = (file,lines,rule) => refuses(file,lines.map(line => readFileSync(here+file,'utf8')+line),rule)

test('only the operation confirms a refund, and only to mark its row',async () => {
  await extended('src/refund.ts',['export default confirm','export = confirm','export const c = confirm',
    'export { confirm as c }','export const o = { confirm }','export const c = confirm.bind(null)',
    'export const all = [].map(confirm)','export type C = typeof confirm',
    'export const f = (a: never): unknown => confirm(a)'])
  const policy = "'../src/policy.ts'"
  for (const file of ['src/refund.ts','src/ports.ts','src/memory/refunds.ts'])
    await refuses(file,["import { confirm as c } from "+policy,"import { 'confirm' as c } from "+policy,
      "import * as p from "+policy,"import p from "+policy,"import p = require("+policy+")",
      "export * from "+policy,"export * as p from "+policy,"export { confirm } from "+policy,
      "export { 'confirm' as c } from "+policy,"export const p = (): unknown => import("+policy+")"])
  // Nor may another module run the operation with a provider of its own.
  await refuses('src/ports.ts',["import { refundOperation } from './refund.ts'",
    "export { refundOperation } from './refund.ts'","export * from './refund.ts'"])
  await extended('src/refund.ts',['export const again = (a: ApprovedRefund, r: RefundRows) =>'+
    ' r.markMoved(confirm(a))'])
  await refuses('src/ports.ts',["import { confirm } from "+policy,
    "// eslint-disable-next-line\nexport * from "+policy])
})

test('the policy exports exactly what is listed, whatever else it names',async () => {
  await extended('src/policy.ts',[
    // A private class that no rule names.
    'class Invented {}\nexport default Invented','export default ApprovedRefund','export default confirm',
    'export const A = ApprovedRefund','export const c = confirm','export { confirm as c }',
    'export { MovedRefund as M }','export class Other extends ApprovedRefund {}','export = ApprovedRefund',
    "export * from './values.ts'","export * as v from './values.ts'",
    "export type { RequestKey } from './values.ts'",'export type Extra = number',
    'export function forge(): void {}'])
  const real = readFileSync(here+'src/policy.ts','utf8')
  await refuses('src/policy.ts',['export { ApprovedRefund, MovedRefund }',
    'export type { ApprovedRefund as A, MovedRefund }']
    .map(line => real.replace('export type { ApprovedRefund, MovedRefund }',line)))
})

test('a file without a boundary entry is refused',async () => {
  add('src/zz_unlisted.ts','export const a = 1\n')
  const [{messages}] = await eslint.lintFiles(['src/zz_unlisted.ts'])
  assert.ok(messages.some(message => message.ruleId === 'refund/boundaries'))
})

test('lint and types refuse the ways to lie about a type',async () => {
  await extended('src/refund.ts',['export const is = (a: unknown): a is never => true',
    'declare const made: never','export type Loose = { add(r: never): void }',
    'export class Loose { add(): void {} }','export function f(): void\nexport function f(): void {}',
    "declare module './policy.ts' {}",'export const merge = Object.assign','export const read = JSON.parse',
    "export const make = Object['create']",'export const r = Reflect',
    'export const g = globalThis',
    'export const e = eval','export const o = Object','export const p = Object.getPrototypeOf'],
    'restricted')
  await extended('src/refund.ts',['// @ts-expect-error: reason\nexport const n: number = null'],
    '@typescript-eslint/ban-ts-comment')
  typecheck(approval+"export const loose = (o: OrderTransactions): "+
    "{ add: (r: Pick<ApprovedRefund, 'key' | 'amount'>) => Promise<void> } => o\n",/not assignable/)
})

test('lint refuses assertions',() => refuses('src/refund.ts',["export const amount = 5 as number"],
  '@typescript-eslint/consistent-type-assertions'))
// Each protected module and one it may not reach, however the path is written.
const boundaries = {
  'src/values.ts':['./policy.ts'],'src/ports.ts':['./memory/orders.ts'],
  'src/policy.ts':['./ports.ts','./memory/orders.ts','../src/memory/orders.ts'],
  'src/refund.ts':['./memory/orders.ts','../src/./memory/orders.ts','./memory/orders.js',
    '../eslint.config.mjs'],
  'src/memory/orders.ts':['./refunds.ts'],'src/memory/provider.ts':['../memory/orders.ts'],
  'src/memory/refunds.ts':['../refund.ts']
}
test('lint refuses each import across a boundary',async () => {
  for (const [file,paths] of Object.entries(boundaries))
    for (const path of paths) await refuses(file,["export * from '"+path+"'","import '"+path+"'",
        "export const load = (): unknown => import('"+path+"')",
        "export type T = typeof import('"+path+"')"])
  await refuses('src/refund.ts',["export const load = (path: string): unknown => import(path)"])
})
test('lint refuses an import cycle',async () => {
  add('src/zz_other.ts',"import { a } from './zz_probe.ts'\nexport const b = (): unknown => a\n")
  add('src/zz_probe.ts',"import { b } from './zz_other.ts'\nexport const a = (): unknown => b\n")
  const [{messages}] = await eslint.lintFiles(['src/zz_probe.ts'])
  assert.ok(messages.some(message => message.ruleId === 'import-x/no-cycle'))
})
