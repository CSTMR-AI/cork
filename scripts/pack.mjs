import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'

export const root = fileURLToPath(new URL('../',import.meta.url))
export function npm(cwd,args,config = {}) {
  const cli = process.env.npm_execpath
  return execFileSync(cli ? process.execPath : 'npm', cli ? [cli,...args] : args, {
    cwd, maxBuffer:8e6, encoding:'utf8', env:{...process.env,
      npm_config_ignore_scripts:'true', npm_config_audit:'false',
      npm_config_fund:'false', npm_config_offline:'true', ...config}
  })
}

// npm 11 and earlier print an array. npm 12 prints an object keyed by package name.
export function packed(output) {
  const [info] = Object.values(JSON.parse(output))
  return info
}

// Use the same npm file selection for the download and installation tests.
export function pack(dest) {
  mkdirSync(dest,{recursive:true})
  const info = packed(npm(root,['pack','--ignore-scripts','--json','--pack-destination',dest]))
  const path = join(dest,info.filename)
  const sha256 = createHash('sha256').update(readFileSync(path)).digest('hex')
  return {...info,path,sha256}
}
