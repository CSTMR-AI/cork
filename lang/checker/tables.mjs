import { error } from './parser.mjs'

// The bundled DatabaseErrors module names the failures an asynchronous adapter
// can report. Keep these kinds in step with the adapter contract.
const failureKinds = new Map([['WriteConflict','conflict'],['UniqueViolation','unique'],
  ['DatabaseUnavailable','unavailable'],['CommitUnknown','unknown']])

// Keep adapter keys independent of the separator chosen for this build.
// A table capability belongs to the declaring module and is never exported.
export function declareTables(m) {
  const tables = m.decls.filter(d => d.kind === 'table')
  for (const d of tables) {
    if (d.row && !['Int','Bool','Text'].includes(d.row)) error(d,'expected table value type Int, Bool or Text')
    d.storage = { key:m.name+'.'+d.id, row:d.row || 'Int' }
    if (m.header?.entries.some(e => e.id === d.id)) error(d,'cannot export table '+d.id+', publish a view instead')
  }
  for (const d of m.decls) {
    if (d.kind !== 'view') continue
    const match = tables.find(t => t.id+'_view' === d.id)
    d.table = d.from || match?.id || (tables.length === 1 && tables[0].id)
    if (!d.table) error(d,'specify a local table with from for view '+d.id)
    const target = m.scope.get('value:'+d.table)
    if (target?.d.kind === 'table') d.storage = target.d.storage
  }
}

export function denyTable(pos,entry) {
  const {owner,id} = entry
  const published = [...owner.exports.values()].find(e => e.d.kind === 'view' && e.d.table === id)
  const view = published && owner.name+'.'+published.id
  const advice = view ? 'Read through view '+view : 'No published view'
  error(pos,owner.name+' owns table '+id+'. Only the owner may access it directly. '+advice,
    {code:'TABLE_OWNERSHIP',owner:owner.name,table:id,view})
}

// A view shares its table's storage, and a parent can link before its nested
// owner. Resolve every clause before any module links a table operation.
export function linkTableFailures(m,findType,bundled) {
  for (const d of m.decls) {
    if (d.kind !== 'table' || !d.fails) continue
    const failures = {}
    for (const id of d.fails) {
      const item = findType(id,d)
      const kind = item && bundled(item.owner) && item.owner.name === 'DatabaseErrors' && failureKinds.get(item.id)
      if (!kind) error(d,'expected a table failure from the library module DatabaseErrors, got '+id)
      if (failures[kind]) error(d,'duplicate table failure '+id)
      failures[kind] = item.key
    }
    d.storage.failures = failures
  }
}

export function linkTables(m,findValue) {
  const transactions = new Map(), versions = new Map()
  function owned(id,d) {
    const item = findValue(id,d)
    if (item?.d?.kind !== 'table' || item.owner !== m) error(d,'unknown local table '+id)
    return item.d.storage.key
  }
  for (const d of m.decls) {
    if (d.kind === 'view') {
      owned(d.table,d)
      if (!m.exports.has('value:'+d.id)) error(d,'publish view '+d.id+' in the module exports')
    }
    if (d.kind === 'migration') {
      const key = owned(d.table,d)
      if (d.version !== (versions.get(key) || 0)+1) error(d,'expected consecutive migration version for '+d.table)
      versions.set(key,d.version)
      d.keys = [key]
    }
    if (d.kind === 'transactionDecl') {
      if (transactions.has(d.transaction)) error(d,'duplicate transaction '+d.transaction)
      const keys = new Set()
      let failures
      for (const id of d.tables) {
        const key = owned(id,d)
        const listed = findValue(id,d).d.storage.failures
        if (listed) failures = {...failures,...listed}
        if (keys.has(key)) error(d,'duplicate table '+key)
        keys.add(key)
      }
      transactions.set(d.transaction,{keys:[...keys],failures})
    }
  }
  return function linkAccess(x,item) {
    if (x.kind === 'transaction') {
      const declared = transactions.get(x.transaction)
      if (!declared) error(x,'undeclared transaction '+x.transaction)
      x.keys = declared.keys
      if (declared.failures) x.failures = declared.failures
    }
    if (!['table','view'].includes(item?.d?.kind)) return
    const op = x.callee.field
    if (item.d.kind === 'view' && op !== 'read') {
      const owner = item.owner.name, view = owner+'.'+item.id
      error(x.callee.value,'read-only view '+view+'. Only the owner '+owner+' may change '+item.d.table,
        {code:'READ_ONLY_VIEW',owner,view,table:item.d.table})
    }
    if (item.d.kind === 'table' && item.owner !== m) denyTable(x,item)
    if (!['write','read','migrate'].includes(op)) error(x,'unknown table operation '+op)
    if (op === 'migrate' && !versions.has(item.d.storage.key)) error(x,'no migrations declared for '+item.id)
    x.storage = { ...item.d.storage,op }
  }
}
