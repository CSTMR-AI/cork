// Shows that the type checker and lint rules refuse the shortcuts they exist for.
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(new URL('.',import.meta.url))
const added = new Set()
after(() => { for (const file of added) rmSync(here+file,{force:true}) })

const run = (tool,args) => spawnSync(process.execPath,[here+'node_modules/'+tool,...args],
  {cwd:here,encoding:'utf8',timeout:120000})

function refused(file,source,tool,args,message) {
  writeFileSync(here+file,source,{flag:'wx'})
  added.add(file)
  try {
    const result = run(tool,args)
    assert.notEqual(result.status,0,file+' was accepted')
    assert.match(result.stdout+result.stderr,message)
  } finally { rmSync(here+file) }
}
const typecheck = (source,message) =>
  refused('src/zz_probe.ts',source,'typescript/bin/tsc',['-p','.'],message)
const lint = (file,source,message) =>
  refused(file,source,'eslint/bin/eslint.js',[file],message)

test('a plain number is not an amount and an object is not an approval',() => {
  typecheck("import type { Amount } from './values.ts'\nexport const amount: Amount = 5\n",
    /not assignable to type 'Amount'/)
  typecheck("import type { ApprovedRefund } from './policy.ts'\n"+
    "import type { RefundRequest } from './values.ts'\n"+
    "export const forge = (r: RefundRequest): ApprovedRefund => ({ key: r.key, amount: r.amount })\n",
    /#key|#amount|missing/)
  typecheck("import type { ApprovedRefund } from './policy.ts'\n"+
    "import type { OrderTransactions } from './ports.ts'\n"+
    "export const early = (o: OrderTransactions, r: ApprovedRefund): Promise<void> => o.add(r)\n",
    /not assignable to parameter of type 'MovedRefund'/)
})

test('lint refuses assertions and imports across a boundary',() => {
  lint('src/zz_probe.ts',"import type { Amount } from './values.ts'\nexport const amount = 5 as Amount\n",
    /consistent-type-assertions/)
  lint('src/memory/zz_probe.ts',"export { memoryOrders } from './orders.ts'\n",
    /knows no other store/)
})

test('lint refuses an import cycle',() => {
  const other = 'src/zz_other.ts'
  writeFileSync(here+other,"import { a } from './zz_probe.ts'\nexport const b = (): unknown => a\n",{flag:'wx'})
  added.add(other)
  try {
    lint('src/zz_probe.ts',"import { b } from './zz_other.ts'\nexport const a = (): unknown => b\n",
      /no-cycle/)
  } finally { rmSync(here+other) }
})
