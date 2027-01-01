import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

const tsc = process.env.CRK_TSC || createRequire(import.meta.url).resolve('typescript/bin/tsc')
const faults = [
  ['cycle', 'store.ts', "import './app.ts'\n"],
  ['internals', 'app.ts', "import { normalize } from './internal.ts'\n"],
  ['write', 'app.ts', "db.write('Todos.Store.todos', id, 'overwritten')", 'store.complete(id)'],
]

for (const [fault, file, replacement, match] of faults) {
  test('strict TypeScript accepts ' + fault + (match ? ' but the behaviour test fails' : ' and tests pass'), t => {
    const dir = mkdtempSync(join(tmpdir(), 'todo-comparison-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const cwd = join(dir, 'examples/m3-todo/ts-baseline')
    mkdirSync(cwd, { recursive: true })
    mkdirSync(join(dir, 'lang/compiler'), { recursive: true })
    for (const name of ['app.ts', 'store.ts', 'internal.ts', 'app.test.mjs', 'tsconfig.json',
      'package.json', '../file-store.mjs', '../../../lang/compiler/runtime.d.ts']) {
      copyFileSync(join(import.meta.dirname, name), join(cwd, name))
    }
    const path = join(cwd, file)
    const source = readFileSync(path, 'utf8')
    if (match) assert.equal(source.split(match).length, 2)
    writeFileSync(path, match ? source.replace(match, replacement) : replacement + source)
    execFileSync(process.execPath, [tsc, '--noEmit', '-p', 'tsconfig.json'], { cwd, stdio: 'inherit' })
    const result = spawnSync(process.execPath, ['--test', '--test-reporter=tap', 'app.test.mjs'], { cwd, encoding: 'utf8' })
    assert.equal(result.status, fault === 'write' ? 1 : 0, result.stdout + result.stderr)
    if (fault === 'write') {
      assert.match(result.stdout, /ERR_ASSERTION/)
      assert.match(result.stdout, /overwritten/)
    }
  })
}
