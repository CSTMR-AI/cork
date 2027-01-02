import { createElement as h, useId, useState } from 'react'
import { useCorkApp } from './use-cork.mjs'

function Status({view}) {
  // One element stays in place, so screen readers hear each change of its text.
  const box = (kind,...children)=>h('div',{className:'box '+kind,role:'status'},...children)
  switch (view.kind) {
    case 'loading': return box('wait','Looking up '+view.code+'…')
    case 'success': return box('ok',h('strong',null,view.item.name),h('br'),view.item.quantity+' in stock')
    case 'unknown': return box('no','No item with code '+view.code+'.')
    case 'fault': return box('bad','The lookup failed. Try again.')
    default: return box('none','Enter an item code.')
  }
}

const Recent = ({rows})=>rows.length
  ? h('ul',null,rows.map((row,index)=>h('li',{key:index},
    h('span',null,row.name+' · '+row.code),h('span',null,row.quantity+' in stock'))))
  : h('p',{className:'none'},'No lookups yet.')

export function StockLookup({start}) {
  const app = useCorkApp(start)
  const inputId = useId()
  const [code,setCode] = useState('')
  const [view,setView] = useState({kind:'idle'})
  const [rows,setRows] = useState([])
  const busy = view.kind==='loading'

  async function submit(event) {
    event.preventDefault()
    const asked = code.trim()
    if (!app || !asked || busy) return
    setView({kind:'loading',code:asked})
    const next = await app.lookup(asked)
    if (next.kind==='cancelled') return
    if (next.kind==='success') setRows(next.rows)
    setView(next)
  }

  return h('main',null,
    h('h1',null,'Stock lookup'),
    h('form',{onSubmit:submit},
      h('label',{htmlFor:inputId},'Item code'),
      h('div',{className:'row'},
        h('input',{id:inputId,value:code,placeholder:'TEA-1',autoComplete:'off',onChange:e=>setCode(e.target.value)}),
        h('button',{disabled:!app || busy},busy?'Looking up':'Look up'))),
    h(Status,{view}),
    h('h2',null,'Recent lookups'),
    h(Recent,{rows}))
}
