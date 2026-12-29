// Synthetic public controls. Only materialize starter + brief for participants.
export const tasks={
  transition:{
    brief:'Repair the order state machine. Keep draft → paid on pay. Allow paid → sent only on ship. Add cancel from draft or paid. All other inputs preserve phase. Keep the public step(phase,event) interface and move the rules into Rules.',
    cork:{
      'Main.crk':`module Main export (step)
import Rules
step : (Text, Text) -> Text
step(phase, event) = Rules.apply_event(phase, event)
`,
      'Rules.crk':`module Rules export (apply_event)
apply_event : (Text, Text) -> Text
apply_event("draft", "pay") = "paid"
apply_event("paid", "ship") = "sent"
apply_event("paid", "cancel") = "cancelled"
apply_event("draft", "cancel") = "cancelled"
apply_event(phase, _) = phase
`},
    ts:{
      'Main.ts':"export { apply_event as step } from './Rules.ts'\n",
      'Rules.ts':`export function apply_event(phase:string,event:string) {
  if (phase==='draft' && event==='pay') return 'paid'
  if (phase==='paid' && event==='ship') return 'sent'
  if ((phase==='paid'||phase==='draft') && event==='cancel') return 'cancelled'
  return phase
}
`},
    starters:{
      cork:`module Main export (step)
step : (Text, Text) -> Text
step("draft", "pay") = "paid"
step(_, "ship") = "sent"
step(phase, _) = phase
`,
      ts:`export function step(phase:string,event:string) {
  if (phase==='draft' && event==='pay') return 'paid'
  return event==='ship'?'sent':phase
}
`},
    cases:[['draft','pay','paid'],['draft','ship','draft'],['paid','ship','sent'],['sent','cancel','sent'],
      ['paid','cancel','cancelled'],['draft','cancel','cancelled'],['paid','pay','paid'],['other','ship','other']]
  },
  wire:{
    brief:'Export normalize(body) from Main. Decode a JSON string containing a customer label. Trim ASCII spaces at both ends and encode as a compact JSON string. Return the text null for malformed input or non-strings. Preserve embedded quotes.',
    cork:{'Main.crk':`module Main export (normalize)
import Text
import Json
import Result

normalize : Text -> Text
normalize(body) = do
  decoded = chain(Json.parse(body), Json.as_text)
  Result.with_default(chain(decoded, s -> Json.stringify(Json.String(Text.trim(s)))), "null")
end
`},
    ts:{'Main.ts':`export function normalize(body:string) {
  try {
    const label:unknown=JSON.parse(body)
    return typeof label==='string'?JSON.stringify(label.trim()):'null'
  } catch { return 'null' }
}
`},
    cases:[['"  Tea  "','"Tea"'],['false','null'],['{','null'],['[]','null'],['""','""'],[JSON.stringify(' a"b '),JSON.stringify('a"b')]]
  },
  quote:{
    brief:'Export quote(sku, quantity) in Main. Return integer cents. Return zero on nonpositive quantity without a lookup. Otherwise await exactly one host:shop lookup(Text) returning unit cents, then multiply. Cork uses Js with JsError and BadData. TypeScript uses bigint and takes the async lookup function as third argument.',
    cork:{'Main.crk':`module Main export (quote)
foreign "host:shop" do
  lookup : Text -> Int needs Js fails JsError, BadData
end
quote : (Text, Int) -> Int needs Js fails JsError, BadData
quote(sku, quantity) = if quantity <= 0 then 0 else lookup(sku) * quantity
`},
    ts:{'Main.ts':`export async function quote(sku:string,n:bigint,lookup:(key:string)=>Promise<bigint>) {
  return n<=0n?0n:(await lookup(sku))*n
}
`},
    cases:[['tea',2,'598'],['coffee',3,'300'],['tea',0,'0'],['tea',-1,'0']]
  }
}
