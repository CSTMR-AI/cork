import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'todo-demo-'))
try {
  const cli = join(import.meta.dirname, 'cli.mjs')
  const store = join(dir, 'todos.json')
  for (const args of [['add', ' Pack lunch '], ['add', 'Buy milk'], ['complete', '1'], ['remove', '2'], ['list']]) {
    execFileSync(process.execPath, [cli, '--store', store, ...args], { stdio: 'inherit' })
  }
} finally {
  rmSync(dir, { recursive: true, force: true })
}
