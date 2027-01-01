// Render the same inputs exercised by lang/docs-examples.test.mjs.
import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { revisionOf } from '../lang/checker/diagnostics.mjs'

const main = source=>({'Main.crk':source})
const value = expression=>'value : Int\nvalue = '+expression
const saved = value('1')
const project = 'check . --json'
const nested = 'module Main export (Inner)\nmodule Inner export ()'
const draft = 'check . --drafts request.json --json'
const request = data=>({'request.json':JSON.stringify(data)})
const edit = {match:'1',text:'2'}
const newline = ' The revision below assumes `Main.crk` ends with one LF. After using Copy code, make sure the saved source includes that newline.'
const store = {'Store.crk':'module Store export (stock_view)\nowns table stock\npublishes view stock_view'}
const read = 'import Store\nget : Int -> Maybe(Int) needs Database\nget(id) = Store.stock_view.read(id)'
const consumers = Object.fromEntries(['A','B','C','D'].map(name=>[name+'.crk','module '+name+' export ()\nimport Shared']))
const files = source=>typeof source==='string' ? main(source) : source

function example(code,meaning,before,fix,after,{setup={},command='check Main.crk --suggest --json',status=1}={}) {
  return {code,meaning,before:files(before),fix,after:files(after),setup,command,status}
}

export const cases = [
  example('AMBIGUOUS_RECORD','The fields alone do not identify one record type.',
    'type Box = { n: Int }\ntype Count = { n: Int }\nget : () -> Int\nget() = do\n  x = { n: 1 }\n  x.n\nend',
    'Annotate the binding with the intended record type.',
    'type Box = { n: Int }\ntype Count = { n: Int }\nget : () -> Int\nget() = do\n  x: Box = { n: 1 }\n  x.n\nend'),
  example('AMBIGUOUS_TYPE','The checker cannot infer a concrete type here.',
    value('length([])'),'Give the list an element or annotate its type.',value('length([1])')),
  example('ARGUMENT_LABEL','An argument label differs from the declaration.',
    value('clamp(1, 0, high: 2)'),'Use the declared label for the lower bound.',value('clamp(1, low: 0, high: 2)')),
  example('BLOCK_ESCAPE','A caller block would escape its scope or run in a forbidden context.',
    'use : (do () -> Int) -> Int\nuse(f) = do\n  g = f\n  g()\nend',
    'Call the block directly.', 'use : (do () -> Int) -> Int\nuse(f) = f()'),
  example('CALL_ARITY','The target cannot be called with this many arguments.',
    value('length()'),'Supply one list. A pipeline already supplies argument one.',value('length([1])')),
  example('CAPABILITY_EXCEEDED','An export requires a service outside its declared bound.',
    'module Main export (elapsed needs ())\nelapsed : Int -> Int needs Clock\nelapsed(start) = Clock.now() - start',
    'Keep the export pure by passing the current time as an argument.',
    'module Main export (elapsed needs ())\nelapsed : (Int, Int) -> Int\nelapsed(start, now) = now - start'),
  example('CATCHALL_WARNING','Five modules import Shared. Project check warns at five importers for Shared, Common, Core or Utils and eight for other names. Look in `warnings`. Exit status stays zero.',
    {'E.crk':'module E export ()\nimport Shared'},'Remove the unnecessary dependency from E. For genuine dependencies, review which responsibilities belong together.',
    {'E.crk':'module E export ()'},{setup:{'Shared.crk':'module Shared export ()',...consumers},command:project,status:0}),
  example('COMMAND_ERROR','A command failed without a more specific diagnostic. Here the manifest version is unsupported.',
    {'crk.json':'{"version":2,"source":"."}'},'Use the supported manifest schema.',
    {'crk.json':'{"version":1,"source":"."}'},{setup:main(saved),command:project,status:2}),
  example('DIVISOR','Integer // and % require a nonzero literal divisor.',
    'half : Int -> Int\nhalf(n) = n // 0','Use the intended nonzero literal. For variable divisors use `div` or `mod` and handle `None`.',
    'half : Int -> Int\nhalf(n) = n // 2'),
  example('IMPURE_CALLBACK','An ordinary callback would need a service or raise a typed failure.',
    'times : () -> List(Int) needs Clock\ntimes() = map([1], x -> Clock.now())',
    'Read the clock once before mapping if the items should share a timestamp.',
    'times : () -> List(Int) needs Clock\ntimes() = do\n  now = Clock.now()\n  map([1], x -> now)\nend'),
  example('INVALID_DRAFT','The proposed project overlay is invalid. Here it contains no files.',
    request({drafts:[]}), 'Supply a discovered file and its proposed contents.',
    request({drafts:[{file:'Main.crk',source:value('2')}]}),{setup:main(saved),command:draft,status:2}),
  example('INVALID_EDIT','The edit request is invalid. Here the replacement lacks a revision.',
    request({edit}),'Copy the current revision from `cork parse Main.crk --json` after reviewing the source.'+newline,
    request({revision:revisionOf(saved+'\n'),edit}),{setup:main(saved),command:'edit Main.crk --patch request.json --json',status:2}),
  example('MISSING_EFFECT','The body uses a service or failure absent from the signature.',
    'now : () -> Int\nnow() = Clock.now()','Declare the dependency if callers can provide it.',
    'now : () -> Int needs Clock\nnow() = Clock.now()'),
  example('MISSING_END','A block is still open. Here the inner module needs an end.',nested,'Close the nested module.',nested+'\nend'),
  example('MISSING_SIGNATURE','An equation has no matching preceding signature.',
    'double(x) = x + x','Give the function its input and result types.','double : Int -> Int\ndouble(x) = x + x'),
  example('MODULE_NOT_FOUND','Import resolution cannot find this module.',
    'import Texts','Check spelling, case and source paths. Here the library module is Text.','import Text'),
  example('NON_EXHAUSTIVE','Some inputs have no matching branch.',
    'bit : Bool -> Int\nbit(true) = 1','Handle the other Boolean value.','bit : Bool -> Int\nbit(true) = 1\nbit(false) = 0'),
  example('PRIVATE_NAME','The requested name is unknown or hidden at this module boundary.',
    'import Box (hidden)','Import the public name instead.','import Box (size)',
    {setup:{'Box.crk':'module Box export (size)\nhidden : Int\nhidden = 1\nsize : Int\nsize = hidden'}}),
  example('READ_ONLY_VIEW','A published view permits reads only.',
    'import Store\nput : Int -> Unit needs Database\nput(id) = Store.stock_view.write(id, 1)',
    'Move the write into the owner and expose an operation for callers.',
    {'Store.crk':'module Store export (stock_view, put)\nowns table stock\npublishes view stock_view\nput : Int -> Unit needs Database\nput(id) = stock.write(id, 1)',
      ...main('import Store\nput : Int -> Unit needs Database\nput(id) = Store.put(id)')},{setup:store}),
  example('SIGNATURE_SYNTAX','The parameter or arrow syntax is invalid.',
    'one : ()\none() = 1','Give the nullary function a result type.','one : () -> Int\none() = 1'),
  example('SOURCE_ERROR','A located source error has no more specific code. Here the equation lacks a right side.',
    value('').trimEnd(),'Complete the expression.',saved),
  example('STALE_REVISION','The saved bytes differ from the revision used to prepare this edit.',
    request({revision:revisionOf(value('0')+'\n'),edit}),'Read the latest file and recheck the match before using its revision from `cork parse Main.crk --json`.'+newline,
    request({revision:revisionOf(saved+'\n'),edit}),{setup:main(saved),command:'edit Main.crk --patch request.json --json'}),
  example('TABLE_OWNERSHIP','A different module owns this table.',
    read.replace('stock_view','stock'),'Use the published view to read the value.',read,{setup:store}),
  example('TEXT_INTERPOLATION','A Text literal contains a placeholder such as `${name}` after escapes are decoded. Cork keeps the placeholder as text. Check reports one entry per matching literal in `warnings`. Exit status stays zero.',
    'greet : Text -> Text\ngreet(name) = "hi ${name}"','Join with `<>`, using `show` for values that are not Text. To keep the characters, write `"$" <> "{name}"`.',
    'greet : Text -> Text\ngreet(name) = "hi " <> name',{command:project,status:0}),
  example('TYPED_FAILURE','Running main raised an unhandled typed failure.',
    'error Empty\nmain : () -> Int fails Empty\nmain() = fail Empty',
    'Return the intended fallback when empty, or handle the error at the call site.',
    'error Empty\nmain : () -> Int fails Empty\nmain() = 0',{command:'run Main.crk --json'}),
  example('TYPE_MISMATCH','The expression has a different type from the one required.',
    value('"1"'),'Use an integer literal for an Int result.',saved),
  example('UNEXPECTED_END','An end has no matching opener.',
    value('if true then 1 else 0 end'),'Remove the extra end after the else branch.',value('if true then 1 else 0')),
  example('UNFILLED_HOLE','A placeholder remains in the program.',
    value('?answer'),'Inspect `cork hole answer Main.crk` and supply an Int.',saved),
  example('UNKNOWN_DECLARATION','A type, service or error name is unknown.',
    'value : Integer\nvalue = 1','Use the declared type name.',saved),
  example('UNKNOWN_FIELD','The record has no field with that name.',
    'type Box = { n: Int }\nget : Box -> Int\nget(x) = x.num','Use a field declared on Box.',
    'type Box = { n: Int }\nget : Box -> Int\nget(x) = x.n'),
  example('UNKNOWN_NAME','No visible value has this name.',
    value('lenght([1])'),'Correct the spelling or import the definition.',value('length([1])'))
]

function blocks(files) {
  return Object.entries(files).map(([name,text])=>'`'+name+'`\n\n~~~'+(name.endsWith('.json')?'json':'cork')+'\n'+text+'\n~~~').join('\n\n')
}

export function render() {
  const sections = cases.map(({code,meaning,command,setup,before,fix,after})=>
    ['## '+code,meaning,'Run `cork '+command+'` with these files.',blocks({...setup,...before}),
      '**Fix** — '+fix,blocks(after)].join('\n\n'))
  return ['# Diagnostic codes',
    'Look for `diagnostics[].code` in JSON output. Project warnings live in `warnings`. Verification outcomes such as `Failed` are check statuses. See [verification](testing.md) for those.',
    'Start each case in an empty directory. Use UTF-8 with LF and one final newline. If Cork is outside your PATH, replace `cork` with `node /absolute/path/to/lang/cork`. After the fix, replace only the files shown and repeat the command.',
    'Generated from `site/diagnostics.mjs`. Run `node site/diagnostics.mjs` in a checkout to refresh this page.',
    ...sections].join('\n\n')+'\n'
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url)
  writeFileSync(new URL('../docs/diagnostics.md',import.meta.url),render())
