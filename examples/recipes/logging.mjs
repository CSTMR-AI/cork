import pino from 'pino'
import { start } from './build/Logging.js'
import { real_console, unwrap, withApp } from './build/crk_runtime.js'

export function record(destination = process.stdout) {
  const log = pino({base:{source:'cork'}},destination)
  const print = line=>log.info('%s',line)
  return withApp(start({Console:real_console},{print}),async app=>unwrap(await app.ready()))
}

if (import.meta.main) await record()
