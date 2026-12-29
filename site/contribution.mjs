import {reduceBundle} from '../lang/feedback/contribution.mjs'
import {codeBox,escape,icon} from './markup.mjs'

// Fixed synthetic input only. The site build must never open the local store.
export function exampleContribution(version) {
  const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0')
  const tag='0'.repeat(64)
  const finding={category:'docs',observed:'The example left me guessing which time unit to use.',
    impact:'medium',quality:'test',confidence:'high'}
  const event={id:id(1),kind:'reported',session:id(2),synthetic:true,project:tag,task:tag,agent:tag,
    complexity:'low',at:1,compiler:tag,version,node:'v24.0.0',platform:'linux',finding}
  const reviewed=reduceBundle({schema:'cork.feedback/1',reviewed:true,events:[event]},id(3),null,
    {event:event.id,topic:'units'})
  return '<section class="packet" aria-label="Synthetic contribution preview">'+
    '<div class="eyebrow"><i></i>Synthetic example</div>'+
    '<strong>Private note</strong><p>“'+escape(finding.observed)+'”</p>'+
    '<details><summary>Inspect the reviewed contribution'+icon('plus')+'</summary>'+
    '<p>The operator chose <code>units</code>. The inbox receives the classification. The sentence stays in the session.</p>'+
    codeBox(JSON.stringify(reviewed,null,2),{lang:'json',title:'Local inbox'})+
    '</details></section>'
}
