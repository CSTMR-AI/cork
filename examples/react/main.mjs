import { createElement, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { fetchStock } from './host.mjs'
import { StockLookup } from './page.mjs'
import { startStock } from './stock.mjs'

const find = fetchStock()
const start = ()=>startStock(find)
createRoot(document.getElementById('root'))
  .render(createElement(StrictMode,null,createElement(StockLookup,{start})))
