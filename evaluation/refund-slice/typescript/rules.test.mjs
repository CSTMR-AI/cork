// Shows that the type checker and lint rules refuse the shortcuts they exist for.
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { rmSync, writeFileSync } from 'node:fs'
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
    assert.ok(messages.some(message => message.ruleId === rule),file+' accepted: '+source)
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
test('only the operation confirms a refund',async () => {
  const policy = "'../src/policy.ts'"
  for (const file of ['src/ports.ts','src/memory/refunds.ts','src/memory/provider.ts'])
    await refuses(file,["import { confirm } from "+policy,"import { confirm as c } from "+policy,
      "import * as p from "+policy,"export * from "+policy,"export { confirm } from "+policy,
      "export const p = (): unknown => import("+policy+")"])
  // Nor may the operation hand it on, and no comment switches a rule off.
  await refuses('src/refund.ts',["export { confirm } from './policy.ts'",
    "import { confirm } from './policy.ts'\nexport { confirm }"])
  await refuses('src/ports.ts',["// eslint-disable-next-line\nexport * from './policy.ts'"])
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
