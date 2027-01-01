import { createHash } from 'node:crypto'

export const optimize = 'https://cdn.mida.so/js/optimize.js?key=1rZ95mgaRyQ6eReyvJKlzx'
const api = 'https://api-us.mida.so'
const mask = 'body{position:relative;overflow:hidden}body::after{position:absolute;top:0;bottom:0;left:0;right:0;content:"";background:#fff;z-index:2147483647}'
const antiFlicker = `
var timeout = 1000;
!function(h,i,d,e){var t,n=h.createElement("style");n.id=e,n.innerHTML='${mask}',h.head.appendChild(n),t=d,i.rmfk=function(){var t=h.getElementById(e);t&&t.parentNode.removeChild(t)},setTimeout(i.rmfk,t)}(document,window,timeout,"abhide");
`
const hash = text=>"'sha256-"+createHash('sha256').update(text).digest('base64')+"'"

// Both templates start with charset, viewport and CSP. Keep the playground's
// own defaults, including its lack of same-origin network access.
export function withMida(html,path) {
  const home = path==='index.html'
  const head = /(<meta name="viewport"[^>]*>\s*)(<meta http-equiv="Content-Security-Policy" content=")([^"]+)">/
  if (!head.test(html)) throw new Error('Missing site head in '+path)
  return html.replace(head,(_,viewport,meta,policy)=>{
    const scripts = ' https://cdn.mida.so/js/ https://openfpcdn.io/botd/v1'+(home?' '+hash(antiFlicker):'')
    const connect = path==='playground.html'?'':"'self' "
    const csp = policy.replace(/script-src [^;]+/,sources=>sources+scripts)+
      '; connect-src '+connect+api+(home?"; style-src 'self' "+hash(mask):'')
    return meta+csp+'"><link rel="preconnect" href="'+api+'" crossorigin>'+
      (home?'<script>'+antiFlicker+'</script>':'')+
      '<script type="text/javascript" async src="'+optimize+'"></script>'+viewport
  })
}
