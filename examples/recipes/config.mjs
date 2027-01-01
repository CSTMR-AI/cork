import { load } from './build/Settings.js'
import { unwrap } from './build/crk_runtime.js'

export function configuration(env) {
  return unwrap(load(env.PORT ?? '',env.APP_NAME ?? ''))
}
