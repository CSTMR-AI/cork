import { buildSite, out } from './build.mjs'
import { listen } from './server.mjs'

await buildSite()
console.log('Run npm run docs:build after changes, then refresh.')
listen(out)
