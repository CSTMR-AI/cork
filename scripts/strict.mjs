import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
execFileSync(process.execPath,['lang/validate.mjs'],{
  stdio:'inherit',env:{...process.env,CRK_TSC:require.resolve('typescript/bin/tsc')}
})
