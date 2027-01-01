import { start, network } from './build/Feed.js'
import { real_js } from './build/crk_runtime.js'

export function openFeed(fetchImpl = fetch, origin = 'https://feed.example') {
  const http = {
    async get(item,signal) {
      const url = new URL('/'+encodeURIComponent(item),origin)
      const response = await fetchImpl(url,{signal})
      if (!response.ok) {
        await response.body?.cancel()
        throw new Error('HTTP '+response.status)
      }
      return response.text()
    }
  }
  return start({Http:network,Js:real_js},{host:{http}})
}
