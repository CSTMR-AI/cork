// Runs one revision of the upstream refund workflow and prints what was stored.
const {createHash} = require('node:crypto')
const {execFileSync} = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')
const {ContainerRegistrationKeys:keys,Modules,createMedusaContainer} = require('@medusajs/framework/utils')
const {asValue} = require('@medusajs/framework/awilix')

const file = 'packages/core/core-flows/src/payment/workflows/refund-payment.ts'
const revision = process.argv[2]
if (!['before','after'].includes(revision)) throw new Error('Use before or after')

let source = fs.readFileSync(path.join(__dirname,'upstream/refund-payment.ts'),'utf8')
if (revision==='after') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'refund-'))
  try {
    fs.mkdirSync(path.join(dir,path.dirname(file)),{recursive:true})
    fs.writeFileSync(path.join(dir,file),source)
    // The ceiling stops git from finding a repository above the copy.
    execFileSync('git',['apply',path.join(__dirname,'upstream/fix.patch')],
      {cwd:dir,env:{...process.env,GIT_CEILING_DIRECTORIES:path.dirname(dir)}})
    source = fs.readFileSync(path.join(dir,file),'utf8')
  } finally { fs.rmSync(dir,{recursive:true,force:true}) }
}
const blob = createHash('sha1').update(`blob ${Buffer.byteLength(source)}\0${source}`).digest('hex')

// The workflow's relative imports come from the published package. Requiring
// single files avoids its index, which registers the packaged refund workflow.
const dist = path.join(path.dirname(require.resolve('@medusajs/core-flows')),'.')
const imports = {
  '../../common':'common/index.js',
  '../../locking':'locking/index.js',
  '../../order/steps/add-order-transaction':'order/steps/add-order-transaction.js',
  '../../order/workflows/payments/create-order-refund-credit-lines':'order/workflows/payments/create-order-refund-credit-lines.js',
  '../steps/refund-payment':'payment/steps/refund-payment.js'
}
const compiled = {exports:{}}
new Function('require','exports',ts.transpileModule(source,{compilerOptions:{
  module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(
  name=>require(imports[name]?path.join(dist,imports[name]):name),compiled.exports)

// In-memory stand-ins for the database modules and the payment provider.
const provider = [], refunds = [], transactions = []
const payment = ()=>({id:'pay_1',payment_collection_id:'paycol_1',currency_code:'usd',
  amount:100,raw_amount:{value:'100',precision:20},captures:[{raw_amount:{value:'100',precision:20}}],
  refunds:refunds.map(refund=>({...refund}))})
// The order already owes more than both refunds, so no credit line is needed.
const order = {id:'order_1',currency_code:'usd',summary:{pending_difference:-100}}
const rows = {payment,order_payment_collection:()=>({order:{id:order.id}}),order:()=>order}
let failOrderWrite = true

const container = createMedusaContainer()
const provide = (name,value)=>container.register(name,asValue(value))
provide(keys.REMOTE_QUERY,async ({entryPoint})=>{
  if (!rows[entryPoint]) throw new Error('Unexpected query '+entryPoint)
  return [rows[entryPoint]()]
})
provide(keys.QUERY,{graph:async({entity,filters})=>({data:entity==='refund'?
  refunds.filter(r=>r.idempotency_key===filters.idempotency_key):
  transactions.filter(t=>t.reference_id===filters.reference_id)})})
provide(Modules.PAYMENT,{refundPayment:async({amount,idempotency_key})=>{
  provider.push(amount)
  refunds.push({id:'refund_'+(refunds.length+1),amount,raw_amount:{value:String(amount),precision:20},idempotency_key})
  return payment()
}})
provide(Modules.ORDER,{
  listOrderTransactions:async({$or})=>transactions.filter(t=>$or.some(q=>q.reference_id===t.reference_id)),
  addOrderTransactions:async data=>{
    if (failOrderWrite) { failOrderWrite = false; throw new Error('order bookkeeping failed') }
    const created = data.map((t,i)=>({...t,id:`trx_${transactions.length+i+1}`}))
    transactions.push(...created)
    return created
  },
  deleteOrderTransactions:async()=>{}
})
provide(Modules.LOCKING,{acquire:async()=>{},release:async()=>true})
provide(Modules.EVENT_BUS,{emit:async()=>{},releaseGroupedEvents:async()=>{},clearGroupedEvents:async()=>{}})

const stored = ()=>({provider:[...provider],refunds:refunds.map(r=>r.amount),
  transactions:transactions.map(t=>[t.reference_id,Number(String(t.amount.numeric ?? t.amount))])})
const refund = (amount,key)=>compiled.exports.refundPaymentWorkflow(container)
  .run({input:{payment_id:'pay_1',amount,idempotency_key:key},throwOnError:false})

async function main() {
  const interrupted = (await refund(25,'rma_1_refund')).errors[0]?.error?.message
  const afterInterruption = stored()
  const later = await refund(10,'rma_2_refund')
  if (later.errors.length) throw later.errors[0].error
  console.log(JSON.stringify({blob,interrupted,afterInterruption,...stored()}))
}
main().then(()=>process.exit(0),error=>{ console.error(error); process.exit(1) })
