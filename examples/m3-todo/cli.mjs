import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { fileStore } from './file-store.mjs'

const root = import.meta.dirname
const usage = 'Usage: cli.mjs [--store PATH] add TITLE | complete ID | remove ID | get ID | list'

function print({ id, title, done }) {
  console.log(`${id} [${done ? 'x' : ' '}] ${title}`)
}

function value(result) {
  const [item] = result.args
  if (result.tag === 'Ok') return item
  if (item.tag === 'InvalidTitle') throw Error('Invalid title: use 1 to 80 characters after trimming')
  if (item.tag === 'NotFound') throw Error('Not found: ' + item.args[0])
  throw Error(item.tag)
}

async function execute(app, command, input) {
  if (command === 'list') return value(await app.list()).forEach(print)
  let id
  if (command === 'add') {
    id = value(await app.add(input))
  } else {
    if (!/^[1-9][0-9]*$/.test(input)) throw Error('Invalid ID: ' + input)
    id = BigInt(input)
    if (command === 'remove') {
      value(await app.remove(id))
      console.log('Removed ' + id)
      return
    }
    if (command === 'complete') value(await app.complete(id))
  }
  const found = value(await app.get(id))
  if (found.tag === 'None') throw Error('Not found: ' + id)
  print(found.args[0])
}

async function main() {
  const { values, positionals } = parseArgs({ options: { store: { type: 'string' } }, allowPositionals: true })
  const [command, input] = positionals
  if (!['add', 'complete', 'remove', 'get', 'list'].includes(command) ||
      positionals.length !== (command === 'list' ? 1 : 2)) throw Error(usage)
  const store = fileStore(values.store ?? process.env.TODO_STORE ?? join(root, 'todos.json'))
  const out = mkdtempSync(join(tmpdir(), 'todo-build-'))
  try {
    execFileSync(process.execPath, [join(root, '../../lang/cork'), 'build', join(root, 'cork'), '--out', out])
    const { start } = await import(pathToFileURL(join(out, 'TodoApp.js')))
    const { database } = await import(pathToFileURL(join(out, 'crk_runtime.js')))
    const app = await start({ Database: database(store) })
    try {
      await execute(app, command, input)
    } finally {
      await app.stop()
    }
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
}

try {
  await main()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
