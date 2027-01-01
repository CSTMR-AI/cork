import { start, postgres } from './build/Reports.js'
import { real_js, unwrap, withApp } from './build/crk_runtime.js'

export function popular(db,region) {
  const orders = {
    async repeat_items(region,signal) {
      signal.throwIfAborted()
      const {rows} = await db.query(
        'SELECT item FROM orders WHERE region = $1 GROUP BY item HAVING count(*) > 1 ORDER BY item',
        [region])
      return rows.map(row=>row.item)
    }
  }
  return withApp(start({Orders:postgres,Js:real_js},{host:{orders}}),async app=>unwrap(await app.popular(region)))
}
