import { closeSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'

function snapshot(path) {
  try {
    return readFileSync(path, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return undefined
    throw error
  }
}

// Exclusive creation serializes the compare and rename. Only the final rename
// publishes data, so a failed commit can still discard the entire transaction.
function publish(path, before, after) {
  const pending = path + '.pending'
  const fd = openSync(pending, 'wx', 0o600)
  try {
    try {
      if (snapshot(path) !== before) throw Error('Transaction conflict, reopen the store')
      writeFileSync(fd, after)
    } finally {
      closeSync(fd)
    }
    renameSync(pending, path)
  } catch (error) {
    rmSync(pending, { force: true })
    throw error
  }
}

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const isVersion = value => Number.isSafeInteger(value) && value >= 0
const isInteger = value => typeof value === 'string' && /^(0|-?[1-9][0-9]*)$/.test(value)

// Keys are decimal strings. A tagged integer keeps 42n distinct from "42".
function decode(source) {
  const data = JSON.parse(source)
  if (!isRecord(data)) throw Error('Invalid store')
  for (const [name, table] of Object.entries(data)) {
    if (!isVersion(table?.version) || !isRecord(table.rows)) throw Error('Invalid table: ' + name)
    for (const [id, value] of Object.entries(table.rows)) {
      if (!isInteger(id)) throw Error('Invalid key in ' + name)
      if (typeof value === 'string' || typeof value === 'boolean') continue
      if (!isInteger(value?.int) || Object.keys(value).length !== 1) throw Error('Invalid row in ' + name)
      table.rows[id] = BigInt(value.int)
    }
  }
  return new Map(Object.entries(data))
}

export function fileStore(path) {
  let source = snapshot(path)
  let tables = decode(source ?? '{}')

  function begin(keys) {
    const before = source
    const staged = new Map(keys.map(key => [
      key, structuredClone(tables.get(key) ?? { version: 0, rows: {} }),
    ]))
    let dirty = false
    function table(key) {
      if (!staged.has(key)) throw Error('Table outside active transaction: ' + key)
      return staged.get(key)
    }
    return {
      read: (key, id) => table(key).rows[id],
      write(key, id, value) {
        if (typeof id !== 'bigint' || !['bigint', 'string', 'boolean'].includes(typeof value))
          throw TypeError('Invalid database write')
        table(key).rows[id] = value
        dirty = true
      },
      version: key => table(key).version,
      setVersion(key, version) {
        if (!isVersion(version)) throw Error('Invalid migration version')
        table(key).version = version
        dirty = true
      },
      commit() {
        if (!staged.size) throw Error('No active transaction')
        if (dirty) {
          const next = new Map([...tables, ...staged])
          const after = JSON.stringify(Object.fromEntries(next), (_, value) =>
            typeof value === 'bigint' ? { int: String(value) } : value, 2) + '\n'
          publish(path, before, after)
          source = after
          tables = next
        }
        staged.clear()
      },
      rollback() { staged.clear() },
    }
  }

  return {
    read: (key, id) => tables.get(key)?.rows[id],
    write(key, id, value) {
      const tx = begin([key])
      tx.write(key, id, value)
      tx.commit()
    },
    begin,
  }
}
