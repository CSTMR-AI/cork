// Shows that the type checker and lint rules refuse the shortcuts they exist for.
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { ESLint } from 'eslint'

const here = fileURLToPath(new URL('.',import.meta.url))
const added = new Set()
after(() => { for (const file of added) rmSync(here+file,{force:true}) })

function add(file,source) {
  writeFileSync(here+file,source,{flag:'wx'})
  added.add(file)
}

function typecheck(source,message) {
  add('src/zz_probe.ts',source)
  try {
    const result = spawnSync(process.execPath,[here+'node_modules/typescript/bin/tsc','-p','.'],
      {cwd:here,encoding:'utf8',timeout:120000})
    assert.notEqual(result.status,0,'accepted: '+source)
    assert.match(result.stdout,message)
  } finally { rmSync(here+'src/zz_probe.ts') }
}

// Lints the source as if it were that file.
const eslint = new ESLint({cwd:here})
async function refuses(file,source,rule) {
  const [{messages}] = await eslint.lintText(source,{filePath:here+file})
  assert.ok(messages.some(message => message.ruleId === rule),file+' accepted: '+source)
}

const approval = "import type { ApprovedRefund } from './policy.ts'\n"
const orders = "import type { OrderTransactions } from './ports.ts'\n"

test('a plain number is not an amount and an object is not an approval',() => {
  typecheck("import type { Amount } from './values.ts'\nexport const amount: Amount = 5\n",
    /not assignable to type 'Amount'/)
  typecheck(approval+"import type { RefundRequest } from './values.ts'\n"+
    "export const forge = (r: RefundRequest): ApprovedRefund => ({ key: r.key, amount: r.amount })\n",
    /#key|#amount|missing/)
  for (const name of ['ApprovedRefund','MovedRefund'])
    typecheck("import { "+name+" } from './policy.ts'\nexport const made = "+name+"\n",
      /exported using 'export type'/)
})

test('an approval is not a moved refund until a provider answers',() => {
  typecheck(approval+orders+
    "export const early = (o: OrderTransactions, r: ApprovedRefund): Promise<void> => o.add(r)\n",
    /not assignable to parameter of type 'MovedRefund'/)
  typecheck(approval+orders+"import { moved } from './policy.ts'\n"+
    "export const early = (o: OrderTransactions, r: ApprovedRefund): Promise<void> => o.add(moved(r))\n",
    /has no exported member/)
})

test('only the operation confirms a refund',async () => {
  const policy = "'../src/policy.ts'"
  for (const file of ['src/ports.ts','src/memory/refunds.ts','src/memory/provider.ts'])
    for (const source of ["import { confirm } from "+policy+"\nexport const c = confirm\n",
      "import { confirm as c } from "+policy+"\nexport const d = c\n",
      "import * as p from "+policy+"\nexport const c = p\n","export * from "+policy+"\n",
      "export { confirm } from "+policy+"\n","export const p = (): unknown => import("+policy+")\n"])
      await refuses(file,source,'refund/boundaries')
  // Nor may the operation hand it on, and no comment switches a rule off.
  for (const source of ["export { confirm } from './policy.ts'\n",
    "import { confirm } from './policy.ts'\nexport { confirm }\n"])
    await refuses('src/refund.ts',source,'refund/boundaries')
  await refuses('src/ports.ts',"// eslint-disable-next-line\nexport * from './policy.ts'\n",
    'refund/boundaries')
})

test('lint refuses assertions',async () => {
  await refuses('src/refund.ts',"export const amount = 5 as number\n",
    '@typescript-eslint/consistent-type-assertions')
})

// Each protected module and one it may not reach, however the path is written.
const boundaries = [
  ['src/values.ts','./policy.ts'],['src/policy.ts','./ports.ts'],['src/ports.ts','./memory/orders.ts'],
  ['src/policy.ts','./memory/orders.ts'],['src/policy.ts','../src/memory/orders.ts'],
  ['src/refund.ts','./memory/orders.ts'],['src/refund.ts','../src/./memory/orders.ts'],
  ['src/refund.ts','./memory/orders.js'],['src/refund.ts','../eslint.config.mjs'],
  ['src/memory/provider.ts','../memory/orders.ts'],['src/memory/orders.ts','./refunds.ts'],
  ['src/memory/refunds.ts','../refund.ts']
]

test('lint refuses each import across a boundary',async () => {
  for (const [file,path] of boundaries)
    for (const source of ["export * from '"+path+"'\n","import '"+path+"'\n",
      "export const load = (): unknown => import('"+path+"')\n",
      "export type T = typeof import('"+path+"')\n"])
      await refuses(file,source,'refund/boundaries')
  await refuses('src/refund.ts',"export const load = (path: string): unknown => import(path)\n",
    'refund/boundaries')
})

test('lint refuses an import cycle',async () => {
  add('src/zz_other.ts',"import { a } from './zz_probe.ts'\nexport const b = (): unknown => a\n")
  add('src/zz_probe.ts',"import { b } from './zz_other.ts'\nexport const a = (): unknown => b\n")
  const [{messages}] = await eslint.lintFiles(['src/zz_probe.ts'])
  assert.ok(messages.some(message => message.ruleId === 'import-x/no-cycle'))
})
