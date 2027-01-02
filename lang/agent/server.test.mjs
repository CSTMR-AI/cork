import test from 'node:test'
import pkg from '../../package.json' with {type:'json'}
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Readable, Writable } from 'node:stream'
import { init } from '../project/project.mjs'
import { revisionOf } from '../checker/diagnostics.mjs'
import { invoke, rootDirectory, tools } from './tools.mjs'
import { serve, session } from './server.mjs'

function fixture(t,name = 'project') {
  const dir = mkdtempSync(join(tmpdir(),'crk-mcp-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const {root,manifest,main} = init(join(dir,name))
  const tool = (name,args)=>invoke(root,'crk_'+name,args)
  return {dir,root,manifest,main,tool}
}
const request = (id,method,params)=>({jsonrpc:'2.0',id,method,params})
const hello = request(1,'initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'test',version:'1'}})
const ready = request(undefined,'notifications/initialized')
const list = request(2,'tools/list')

test('initialization, negotiation and tools follow the read-only stdio protocol',t=>{
  const {root,manifest} = fixture(t)
  assert.equal(rootDirectory(manifest),root)
  const answer = session(root)
  assert.equal(answer(list).error.code,-32002)
  const response = answer(hello)
  assert.equal(response.result.serverInfo.name,'cork')
  assert.equal(response.result.serverInfo.version.split('+')[0],pkg.version)
  assert.equal(response.result.protocolVersion,'2025-11-25')
  assert.deepEqual(response.result.capabilities,{tools:{listChanged:false}})
  assert.equal(answer(ready),undefined)
  assert.deepEqual(answer(request(3,'ping')).result,{})
  assert.equal(answer(list).result.tools.length,11)
  for (const tool of tools) {
    assert.equal(tool.annotations.readOnlyHint,true)
    assert.equal(tool.inputSchema.additionalProperties,false)
  }
  assert.equal(answer(request(4,'tools/call',{name:'crk_build'})).error.code,-32602)
  assert.equal(answer(request(5,'resources/read')).error.code,-32601)
  assert.equal(answer(request(undefined,'notifications/cancelled')),undefined)
  assert.equal(answer(hello).error.code,-32600)
  assert.equal(session(root)(request(1,'initialize',{protocolVersion:'future'})).result.protocolVersion,'2025-11-25')
})

function checkSession(root) {
  const answer = session(root)
  answer(hello)
  answer(ready)
  return args=>answer(request(3,'tools/call',{name:'crk_check',arguments:args})).result
}

test('crk_check keeps the syntax diagnostic for a long binding name',t=>{
  const {root} = fixture(t)
  const source = 'let '+'x'.repeat(70000)+' = 1'
  const {structuredContent:data} = checkSession(root)({drafts:[{file:'src/Main.crk',source}]})
  assert.equal(data.error,undefined)
  const [issue] = data.diagnostics
  assert.equal(issue.code,'SOURCE_ERROR')
  assert.deepEqual(issue.span,{start:4,end:70004})
  assert.match(issue.message,/Cork has no let\. Write x = value inside do … end\.$/)
})

test('crk_check fits interpolation warnings to the UTF-8 result including draft metadata',t=>{
  const {root,main} = fixture(t,'project-🌷')
  const check = checkSession(root)
  const quiet = check().structuredContent
  assert.equal(quiet.ok,true)
  assert.ok(!('warnings' in quiet) && !('warningsOmitted' in quiet))
  const source = 'xs : List(Text)\nxs = ['+Array(1500).fill('"${name}"').join(',')+']\n'
  writeFileSync(main,source)
  const file = 'src/Main.crk'
  for (const args of [{},{drafts:[{file,source}]}]) {
    const {isError,content,structuredContent:data} = check(args)
    assert.equal(isError,false)
    assert.equal(data.ok,true)
    assert.deepEqual(data.diagnostics,[])
    if (args.drafts) assert.equal(data.drafts[0].sourceRevision,revisionOf(source))
    assert.equal(content[0].text,JSON.stringify(data))
    const bytes = Buffer.byteLength(content[0].text)
    assert.ok(bytes <= 192*1024)
    assert.ok(data.warnings.length > 0 && data.warningsOmitted > 0)
    assert.equal(data.warnings.length+data.warningsOmitted,1500)
    assert.equal(data.warnings[0].code,'TEXT_INTERPOLATION')
    assert.match(data.warnings[0].message,/Main\.crk:2:7:/)
    assert.ok(bytes+1+Buffer.byteLength(JSON.stringify(data.warnings.at(-1))) > 192*1024)
  }
})

test('crk_check keeps a successful result even when only its original fields fit',t=>{
  const {root} = fixture(t)
  const check = checkSession(root)
  const drafts = Array.from({length:32},(_,i)=>{
    const file = 'src/M'+i+'.crk', source = 'module M'+i+' export ()\nx : Text\nx = "ok"'
    writeFileSync(join(root,file),source)
    return {file,source}
  })
  // Redundant path components resolve away but are echoed in draft revisions.
  let left = 192*1024-Buffer.byteLength(check({drafts}).content[0].text)
  for (const [i,row] of drafts.entries()) {
    const bytes = Math.floor(left/(drafts.length-i))
    row.file = '界'.repeat(Math.floor((bytes-4)/3))+'a'.repeat((bytes-4)%3)+'/../'+row.file
    left -= bytes
  }
  const full = check({drafts})
  assert.equal(full.isError,false)
  assert.equal(Buffer.byteLength(full.content[0].text),192*1024)
  const path = drafts[0].file
  drafts[0].file = 'a'+path
  assert.match(check({drafts}).structuredContent.error,/Result is too large/)
  drafts[0].file = path
  drafts[0].source = drafts[0].source.replace('ok','${name}')
  const warned = check({drafts})
  assert.equal(warned.isError,false)
  assert.equal(warned.structuredContent.drafts.length,32)
  assert.equal(warned._meta.warningsOmitted,1)
  assert.equal(Buffer.byteLength(warned.content[0].text),192*1024)
  // Removing eight three-byte characters makes room for just the count.
  drafts[0].file = path.slice(8)
  const counted = check({drafts})
  assert.equal(counted.isError,false)
  assert.equal(counted.structuredContent.warningsOmitted,1)
  assert.equal(counted.structuredContent.warnings,undefined)
})

test('crk_check reports one warning for a nested literal shared by two entries',t=>{
  const {root,main} = fixture(t)
  writeFileSync(join(root,'src/A.crk'),'module A export (B)\n  module B export (x)\n    x : Text\n    x = "${name}"\n  end\nend\n')
  writeFileSync(main,'module Main export ()\nimport A.B')
  writeFileSync(join(root,'src/Other.crk'),'module Other export ()\nimport A.B')
  const result = checkSession(root)().structuredContent
  assert.equal(result.entries,2)
  assert.equal(result.warnings.length,1)
  assert.match(result.warnings[0].message,/A\.crk:4:9:/)
  assert.ok(!('warningsOmitted' in result))
})

test('the client can check unsaved changes, inspect holes and repair dependencies without touching disk',t=>{
  const {root,main,tool} = fixture(t)
  const file = 'src/Line.crk', path = join(root,file)
  const code = 'module Line export (price)\nprice : Int -> Int\nprice(n) = n * 2'
  writeFileSync(path,code)
  writeFileSync(main,'module Main export (main)\nimport Line\nmain : () -> Int\nmain() = Line.price(1)')
  const saved = tool('check')
  assert.equal(saved.modules,2)
  const source = code.replace('n * 2','?total')
  assert.equal(tool('hole',{name:'total',file,source}).holes[0].expected,'Int')
  const context = tool('context',{name:'Line.price',file,source})
  assert.equal(context.focus.revision,revisionOf(source))
  assert.match(context.content,/Main.main/)
  assert.match(context.content,/\?total : Int/)
  const invalid = tool('check',{file,source:code.replace('-> Int','-> Bool').replace('n * 2','true')})
  assert.equal(invalid.ok,false)
  assert.equal(invalid.diagnostics[0].file,main)
  const draft = code.replace('n * 2','lenght(["🌷"])')
  const [issue] = tool('check',{file,source:draft}).diagnostics
  assert.equal(issue.revision,revisionOf(draft))
  assert.equal(issue.edit.text,'length')
  assert.equal(tool('check').revision,saved.revision)
  assert.equal(readFileSync(path,'utf8'),code)
  assert.ok(!existsSync(join(root,'generated')))
  assert.ok(!existsSync(join(root,'src','.crk-cache')))
  writeFileSync(path,code.replace('2','3'))
  assert.notEqual(tool('check').revision,saved.revision)
})

test('tools use the installed guide, samples, API, type search and static interop',t=>{
  const {root,tool} = fixture(t)
  assert.match(tool('learn',{topic:'3'}).examples[0].source,/module Orders/)
  assert.equal(tool('learn',{topic:'help build'}).commandInfo.execution,'adapters')
  assert.ok(tool('learn',{topic:'prompts'}).prompts.some(p=>p.id==='review'))
  assert.match(tool('learn',{topic:'prompt review'}).content,/Leave files unchanged/)
  assert.equal(tool('learn',{topic:'prompt missing'}).ok,false)
  assert.ok(tool('learn',{topic:'commands'}).commands.some(c=>c.name==='lsp'))
  assert.ok(tool('examples',{term:'checkout'}).examples.some(e=>e.id === 3))
  assert.match(tool('library',{module:'Text'}).content,/Text.segments/)
  const result = tool('find',{term:'group by',limit:1})
  assert.equal(result.matches[0].name,'Dict.group_by')
  assert.match(result.matches[0].source,/^import Dict/)
  assert.equal(tool('find',{term:'clock',limit:51}).ok,false)
  const first = tool('search',{type:'Text -> Bool',library:true,limit:1})
  const next = tool('search',{type:'Text -> Bool',library:true,offset:1,limit:1})
  assert.equal(first.matches.length,1)
  assert.notDeepEqual(first.matches,next.matches)
  assert.match(tool('interop',{module:'Main'}).content,/pure +main/)
  assert.ok(tool('why',{name:'twice doubles an input'}).checks[0].dependencies.includes('Main.twice'))
  assert.match(tool('explore').content,/exports main/)
  const marker = join(root,'src','executed')
  writeFileSync(join(root,'src','External.crk'),'module External export ()\nforeign "./effect.mjs" do\n  call : () -> Text needs Js fails JsError, BadData\nend')
  writeFileSync(join(root,'src','effect.mjs'),'import {writeFileSync} from "node:fs"; writeFileSync('+JSON.stringify(marker)+',"executed")')
  assert.match(tool('interop').content,/effect.mjs/)
  assert.equal(tool('check').ok,true)
  assert.equal(existsSync(marker),false)
})

test('server confines inputs and linked source to the selected tree and standard library',t=>{
  const {root,dir,manifest,main,tool} = fixture(t)
  const path = join(dir,'Secret.crk')
  const sentinel = 'MUST_BE_PRIVATE'
  writeFileSync(path,'module Secret export (value)\nvalue : Text\nvalue = "'+sentinel+'"')
  for (const args of [{file:'../Secret.crk',source:''},{file:main,source:''},{file:'src/Main.crk'},{source:''},{write:true}])
    assert.equal(tool('check',args).ok,false)
  for (const args of [{maxBytes:60},{name:67},{name:'Main',library:true,file:'src/Main.crk',source:'bad'}])
    assert.equal(tool('context',args).ok,false)
  assert.equal(tool('search',{}).ok,false)
  assert.equal(tool('check',{file:'src/Main.crk',source:'module Main export ()\nimport Text'}).ok,true)
  symlinkSync(path,join(root,'src','Secret.crk'))
  writeFileSync(main,'module Main export ()\nimport Secret')
  const linked = tool('context',{name:'Secret.value'})
  assert.equal(linked.ok,false)
  assert.ok(!JSON.stringify(linked).includes(sentinel))
  writeFileSync(manifest,JSON.stringify({version:1,paths:['..']}))
  assert.equal(tool('check').ok,false)
  writeFileSync(manifest,JSON.stringify({version:1,source:'..'}))
  assert.equal(tool('check').ok,false)
  rmSync(manifest)
  symlinkSync(path,manifest)
  assert.equal(tool('check').ok,false)
  assert.ok(!JSON.stringify(tool('check')).includes(sentinel))
})

test('fragmented UTF-8, notifications, parse errors and large requests preserve framing',async t=>{
  const {root} = fixture(t)
  const messages = [hello,ready,list,request('🌷','tools/call',{name:'crk_context',arguments:{name:'twice'}})]
  const bytes = Buffer.from(messages.map(m=>JSON.stringify(m)+'\r\n').join(''))
  const input = Readable.from([Buffer.from('{\n'),Buffer.alloc(4*1024*1024+1,97),Buffer.from('\n'),
    ...Array.from(bytes,n=>Buffer.from([n]))])
  let output = ''
  await serve(root,input,new Writable({write(chunk,encoding,done){output+=chunk; done()}}))
  const results = output.trim().split('\n').map(s=>JSON.parse(s))
  assert.equal(results[0].error.code,-32700)
  assert.equal(results[1].error.code,-32600)
  assert.deepEqual(results.slice(2).map(r=>r.id),[1,2,'🌷'])
  const {isError,content,structuredContent} = results.at(-1).result
  assert.equal(isError,false)
  assert.deepEqual(JSON.parse(content[0].text),structuredContent)
  assert.match(structuredContent.content,/Main.twice/)
})

test('the executable serves MCP with no log noise on stdout',t=>{
  const {root,dir} = fixture(t)
  const cli = fileURLToPath(new URL('../crk',import.meta.url))
  const input = join(dir,'in'), output = join(dir,'out')
  const check = request(3,'tools/call',{name:'crk_check'})
  writeFileSync(input,[hello,ready,list,check].map(m=>JSON.stringify(m)+'\n').join(''))
  const stdin = openSync(input,'r'), stdout = openSync(output,'w')
  try { execFileSync(process.execPath,[cli,'mcp',root,'--stdio'],{stdio:[stdin,stdout,'inherit']}) }
  finally { closeSync(stdin); closeSync(stdout) }
  const results = readFileSync(output,'utf8').trim().split('\n').map(s=>JSON.parse(s))
  assert.deepEqual(results.map(r=>r.id),[1,2,3])
  assert.equal(results.at(-1).result.structuredContent.ok,true)
})
