import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { inspect } from 'node:util'
import { parse, parseTokens, sourceTree, printSource } from './parser.mjs'
import { error, layout, tokenize, reserved } from './source.mjs'
import { explain } from './explain.mjs'
import { format } from './format.mjs'
import { printChecked } from './print.mjs'
import { check } from './check.mjs'

const samples = readFileSync(new URL('../SAMPLES.md',import.meta.url),'utf8')
const programs = [...samples.matchAll(/~~~crk\n([\s\S]*?)~~~/g)].map(m => m[1])
assert.equal(programs.length,10)
const checked = source => check(source,{tree:true}).tree

for (const [i,source] of programs.entries()) {
  test('Sample ' + i + ' source and format round trips', () => {
    const tree = sourceTree(source)
    assert.equal(tree.diagnostic,undefined)
    assert.equal(printSource(tree),source)
    assert.equal(tree.end,Buffer.byteLength(source))
    const formatted = format(source)
    assert.equal(format(formatted),formatted)
    assert.equal(printChecked(parse(formatted)),printChecked(parse(source)))
  })
  if (![3,6].includes(i)) test('Sample ' + i + ' checked tree survives printing', () => {
    const tree = checked(source)
    const printed = printChecked(JSON.parse(JSON.stringify(tree)))
    assert.deepEqual(checked(printed),tree)
  })
}

test('lossless Unicode, CRLF, comments and incomplete source', () => {
  for (const source of ['# τ\r\nf : Text\r\nf = "🍎" # é\r\n','f = do\n  (x,\n','x = "unfinished']) {
    const tree = sourceTree(source)
    assert.equal(printSource(tree),source)
    assert.equal(tree.end,Buffer.byteLength(source))
    assert.equal(Boolean(tree.diagnostic),!source.startsWith('#'))
    if (tree.diagnostic) assert.ok(tree.children.some(n => n.kind === 'Error'))
  }
})

test('grammar constructs outside samples', () => {
  const source = `module Demo export (Pairing(..), run)
import M (X(..), use)
opaque type Pairing(a, b) = { type: a, state: b }
interface Extract(f) do
  extract : f(a) -> a
end
implement Extract(Result(_, e)) given Eq(e) do
  extract(Ok(x)) = x
end
run : (List(Int), do Int -> Int) -> Int needs M.Files fails M.Missing
run([x, ..xs], apply) = ensure handle = M.Files.open(x) do
  (a, b) = (x, 2)
  record = { type: a, state: b }
  [record.type, ..xs] |> first()
cleanup status do
  M.Files.close(handle)
end
run([], _) = ?empty
integration contract M.Files with M.Files = M.remote`
  assert.equal(format(format(source)),format(source))
  assert.equal(printSource(sourceTree(source)),source)
})

test('diagnose extra end, stray operators and malformed text', () => {
  assert.throws(() => parse('f(x) = if x then 1 else 2 end'),/if .* has no end/)
  assert.throws(() => parse('f() = do\n  net = 10\n  - 2\n  net\nend'),/end of the previous line/)
  assert.throws(() => parse('a = "#{x}"'),/<> show/)
  assert.throws(() => parse('a = "\\u{d800}"'),/scalar/)
  assert.throws(() => parse('f = x < y < z'),/chained comparison/)
  assert.throws(() => parse('f = _'),/name/)
})

test('uses is contextual and module blocks affect layout like do blocks', () => {
  assert.equal(reserved.has('uses'),false)
  assert.deepEqual(parse('uses : Int\nuses = 42').map(d => d.kind),['sig','eq'])
  const tokens = layout(tokenize(`module Outer export (Inner)
module Inner export (value)
value : Int
end
end
`))
  assert.equal(tokens.filter(t => t.text === '\n').length,2)
  assert.doesNotThrow(() => layout(tokenize('f : Int -> Int\nf(x) = x')))
})

test('parse nested modules, optional top-level end, dotted imports and uses', () => {
  const source = `module Billing export (Refunds)
  module Refunds export (total)
    total : () -> Int
    total() = 42
  end
end
`
  const items = parse(source)
  assert.equal(items.length,2)
  assert.equal(items[0].kind,'module')
  assert.equal(items[0].id,'Billing')
  assert.equal(items[0].items,undefined)
  assert.equal(items[1].kind,'module')
  assert.equal(items[1].id,'Refunds')
  assert.deepEqual(items[1].items.map(d => d.kind),['sig','eq'])
  assert.equal(printSource(sourceTree(source)),source)

  const legacy = parse('module A export (x)\nx : Int\nx = 1\n')
  const closed = parse('module A export (x)\nx : Int\nx = 1\nend\n')
  for (const parsed of [legacy,closed]) {
    assert.deepEqual(parsed.map(d => [d.kind,d.id,d.items]),[['module','A',undefined],['sig','x',undefined],['eq','x',undefined]])
  }

  const headers = parse('module A export (x)\nimport B.C (x)\nuses D, E.F\nx : Int\nx = 1\n')
  assert.equal(headers[1].kind,'import')
  assert.equal(headers[1].id,'B.C')
  assert.equal(headers[2].kind,'uses')
  assert.deepEqual(headers[2].ids,['D','E.F'])
  assert.throws(() => parse('module Outer export (Inner)\nmodule Inner export (x)\nx : Int\nx = 1\n'),/missing end/)
})

test('printing preserves modules, uses and dotted imports', () => {
  const flat = printChecked(parse('module A export (x)\nimport B.C (x)\nuses D, E.F\nx : Int\nx = 1\n'))
  assert.match(flat,/^module A export \(x\)/)
  assert.match(flat,/^import B\.C\(x\)$/m)
  assert.match(flat,/^uses D, E\.F$/m)
  const nested = printChecked(parse(`module Billing export (Refunds)
  module Refunds export (total)
    total : () -> Int
    total() = 42
  end
end
`))
  assert.match(nested,/module Refunds export \(total\)/)
  assert.match(nested,/\nend\n/)
})

test('format keeps flat modules unchanged and indents nested modules and uses', () => {
  const flat = 'module A export (x)\nimport B\nx : Int\nx = 1\n'
  assert.equal(format(flat),'module A export (x)\nimport B\n\nx : Int\nx = 1\n')
  const headers = `module A export (x)
import B
uses C, D.E
x : Int
x = 1
`
  assert.equal(format(headers),`module A export (x)
import B
uses C, D.E

x : Int
x = 1
`)
  const nested = `module Billing export (Refunds)
  module Refunds export (total)
    total : () -> Int
    total() = 42
  end
end
`
  const formatted = format(nested)
  assert.equal(formatted,`module Billing export (Refunds)
  module Refunds export (total)
    total : () -> Int
    total() = 42
  end
end
`)
  assert.equal(format(formatted),formatted)
})

test('layout, attachments, grouping and width', () => {
  assert.equal(format('# note\r\nf:Int -> Int\r\nf(x)=(x+1)  # done\r\n'),
    '# note\nf : Int -> Int\nf(x) = (x + 1) # done\n')
  const long = 'f : (' + Array(28).fill('Int').join(', ') + ') -> Text needs Console fails Timeout'
  const result = format(long)
  assert.ok(result.includes('\n  needs Console\n  fails Timeout'))
  assert.ok(result.split('\n').every(line => line.length <= 100))
  assert.equal(format(result),result)
  assert.equal(format('f(x)=do\ny=x+\n# why\n1\ny\nend'), 'f(x) = do\n  y = x +\n  # why\n    1\n  y\nend\n')
})

test('higher-kinded given is used within definition and resolved per call', () => {
  const source = `lift : (f(a), a -> b) -> f(b) given Functor(f)
lift(xs, op) = map(xs, op)
convert : Result(Int, Text) -> Result(Text, Text)
convert(xs) = lift(xs, x -> show(x))`
  const report = check(source)
  assert.equal(report.evidence[0].given,true)
  assert.deepEqual(report.evidence.find(e => e.key === 'Functor/Result').arguments,['Text'])
  assert.throws(() => check(source.replace(' given Functor(f)','')),/no evidence/)
  assert.throws(() => check(source.replace('f(a), a -> b','f(a), f -> b')),/kind/)
})

test('interface dependencies and parent selection', () => {
  const source = `interface Describe(a) do
  describe : a -> Text
end
implement Describe(List(a)) given Show(a) do
  describe(xs) = show(xs)
end
label : () -> Text
label() = describe([2])`
  const { evidence } = check(source)
  assert.equal(evidence[0].dependencies[0].key,'Show/Int')
  assert.throws(() => check(source.replace(' given Show(a)','')),/no evidence/)
  assert.throws(() => check(source.replace('List(a)','List(Int)')),/invalid implementation/)
})

test('cycles, divisors and on-disk prelude', () => {
  assert.throws(() => check('x : Int\nx = f()\nf : () -> Int\nf() = x'),/initialization cycle/)
  assert.throws(() => check('f : Int -> Int\nf(n) = 7 % n'),/nonzero Int/)
  assert.throws(() => check('f : Int\nf = 1 // 0'),/nonzero Int/)
  assert.throws(() => check('f : Decimal\nf = 1.1234567d'),/six fractional/)
  const prelude = readFileSync(new URL('prelude.crk',import.meta.url),'utf8')
  assert.equal(format(format(prelude)),format(prelude))
})

test('all spec examples are lossless and format twice identically', () => {
  const spec = readFileSync(new URL('../SPEC.md',import.meta.url),'utf8')
  const blocks = [...spec.matchAll(/~~~crk\n([\s\S]*?)~~~/g)]
  assert.equal(blocks.length,9)
  for (const [,source] of blocks) {
    const tree = sourceTree(source)
    assert.equal(tree.diagnostic,undefined)
    assert.equal(printSource(tree),source)
    assert.equal(format(format(source)),format(source))
  }
})

test('prelude implements the library reference and checks its bodies', async () => {
  const { checkPrelude } = await import('./check.mjs')
  const spec = readFileSync(new URL('../SPEC.md',import.meta.url),'utf8')
  const library = spec.split('## 5. Library reference')[1].split('~~~text\n')[1].split('~~~')[0]
  const prelude = readFileSync(new URL('prelude.crk',import.meta.url),'utf8')
  for (const line of library.trim().split('\n')) {
    const signature = line.replace(/^(Clock|Console|Random)\./,'').replace(/ needs (Clock|Console|Random)\b/,'')
    assert.ok(prelude.includes(signature),line)
  }
  const names = checkPrelude().definitions.map(d => d.name)
  assert.equal(names.length,41)
  assert.ok(names.includes('each'))
  assert.ok(names.includes('fold') === false)
})

test('constructor slots remain fixed across arguments and results', () => {
  const valid = `transform : Result(Int, Text) -> Result(Int, Text)
transform(x) = map(x, n -> n + 1)`
  check(valid)
  assert.throws(() => check(valid.replace('-> Result(Int, Text)','-> Result(Int, Bool)')),/expected/)
  assert.throws(() => check(`interface Special(f) do
  special : f(a) -> Int
end
f : () -> Int
f() = special([1])`),/no evidence/)
})

test('checked form drops trivia and desugars a pipeline', () => {
  const prefix = 'double : Int -> Int\ndouble(x) = x + x\nmain : () -> Int\n'
  assert.deepEqual(checked(prefix + 'main() = 21 |> double() # ok'),checked(prefix + 'main() = double((21))'))
})

test('records, laws, patterns and constrained equality reject invalid code', () => {
  assert.throws(() => check(programs[2].replace('price: Money(4)','price: 4')),/expected Money/)
  assert.throws(() => check(programs[8].replace('Store.list()) == Some(item)','Store.list()) == true')),/expected Maybe/)
  assert.throws(() => check('type Box do\n Wrap(Int -> Int)\nend\nsame_box : Box -> Bool\nsame_box(x) = x == x'),/no evidence/)
  assert.throws(() => check('f : List(Int) -> Int\nf([]) = 0'),/non-exhaustive/)
})

test('prelude names are available for local shadowing', () => {
  check('sum : Int -> Int\nsum(x) = x + 1')
  check('f : Int -> Int\nf(length) = length')
})

test('sampling incomplete edits across every program preserves exact input', () => {
  for (const source of programs) {
    for (let stop = 0; stop <= source.length; stop += 7) {
      const prefix = source.slice(0, stop)
      assert.equal(printSource(sourceTree(prefix)),prefix)
    }
  }
})

test('format and roundtrip CLI commands leave their inputs intact', async () => {
  const { main } = await import('./cli.mjs')
  const file = fileURLToPath(new URL('example.crk',import.meta.url))
  const original = readFileSync(file,'utf8')
  for (const command of ['check','format','parse','roundtrip']) {
    const lines = []
    const status = main([command,file],{log:s => lines.push(s),error:assert.fail})
    assert.equal(status,0)
    assert.equal(lines.length,1)
    if (command === 'format') assert.equal(lines[0] + '\n',original)
  }
  assert.equal(readFileSync(file,'utf8'),original)
})

test('the standalone checker prints only the rendered syntax error',t=>{
  const dir = mkdtempSync(join(tmpdir(),'cork-checker-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const file = join(dir,'Main.crk')
  writeFileSync(file,'let x = 1\n# unrelated trailing comment\n')
  const cli = fileURLToPath(new URL('cli.mjs',import.meta.url))
  for (const command of ['parse','roundtrip','format','check','explore']) {
    const {status,stdout,stderr} = spawnSync(process.execPath,[cli,command,file],{encoding:'utf8'})
    assert.equal(status,1,command)
    assert.equal(stdout,'')
    assert.equal(stderr,file+':1:5: expected =, found x. Cork has no let. Write x = value inside do … end.\n',command)
  }
})

test('non-recovering source errors keep diagnostic context out of inspection and JSON',()=>{
  const source = 'let x = 1\n# unrelated trailing comment'
  assert.throws(()=>sourceTree(source,{recover:false}),e=>{
    assert.equal(e.diagnosticMessage,'expected =, found x')
    assert.equal(e.source,source)
    for (const output of [inspect(e),JSON.stringify(e)])
      assert.doesNotMatch(output,/diagnosticMessage|unrelated trailing comment/)
    return true
  })
})

test('syntax errors from other languages name the Cork form',()=>{
  const body = lines=>'f : Int -> Int\nf(n) = do\n  '+lines+'\nend'
  for (const [source,hint] of [
    [body('let x = n\n  x'),/Cork has no let\. Write x = value inside do … end\.$/],
    [body('const x = n\n  x'),/Cork has no const\. Write x = value inside do … end\.$/],
    [body('let count_2 = n\n  count_2'),/Cork has no let\. Write x = value inside do … end\.$/],
    [body('return n'),/Cork has no return\. The last expression is the result\.$/],
    ['f(n) = return n',/Cork has no return\. The last expression is the result\.$/],
    [body('id: (Int -> Int) = x => x\n  id(n)'),/Write x -> value, not =>\.$/],
    [body('let x: Int = n\n  x'),/Cork has no let\./],
    ['f : Int -> Int\nf(n) {\n  n\n}',/Cork has no braces around code\./],
    ['f : Int -> Int\nf(n) = if n > 0 { n } else { 0 }',/Cork has no braces around code\./],
    ['f : Int -> Int\nf(n) = match n {\n}',/Cork has no braces around code\./],
    ['test "one" { expect true }',/Cork has no braces around code\./],
    ['f : List(Int) -> List(Int)\nf(xs) = map(xs, x => x)',/Write x -> value, not =>\.$/],
    ['f : List(Int) -> List(Int)\nf(xs) = map(xs, (x) => x)',/Write x -> value, not =>\.$/],
    ['f : () -> (() -> Int)\nf() = () => 42',/Write x -> value, not =>\.$/],
    ['f : () -> ((Int, Int) -> Int)\nf() = (x, y) => x + y',/Write x -> value, not =>\.$/],
    ['f : () -> ((Int, Int) -> Int)\nf() = do\n  (x, y) => x + y\nend',/^3:11: expected a name\. Write x -> value, not =>\.$/],
    ['identity : () -> (Int -> Int)\nidentity() = do\n  x => x\nend',/^3:6: expected a name\. Write x -> value, not =>\.$/],
    ['f : Maybe(Int) -> Int\nf(m) = match m do\n  Some(x) => x\n  None -> 0\nend',/Write x -> value, not =>\.$/]
  ]) {
    const {diagnostic} = sourceTree(source)
    assert.match(diagnostic,hint,source)
    for (const read of [parse,check,format]) assert.throws(()=>read(source),{message:diagnostic},source)
    if (source.includes('=>') || source.includes('let ')) check(source.replace('=>','->').replace('let ',''))
  }
  // A new line is named in words, not printed into the message.
  assert.throws(()=>parse(body('x y')),{message:/^3:5: expected a new line, found y$/})
  // These names are not reserved, so programs using them still parse.
  assert.ok(parse(body('let = n\n  return = let\n  return')))
})

for (const depth of [900,950,1000]) {
  test(`check preserves bindings and arrow diagnostics at depth ${depth} on the default stack`,()=>{
    const cli = fileURLToPath(new URL('../cork',import.meta.url))
    const file = fileURLToPath(new URL('example.crk',import.meta.url))
    const prefix = 'f : () -> Int\nf() = '+'do\n_ = '.repeat(depth)
    function run(value,status) {
      const input = prefix+value+'\n1\nend'.repeat(depth)
      // Start cold without the test runner's execArgv or NODE_OPTIONS.
      const result = spawnSync(process.execPath,[cli,'check','--stdin',file,'--json'],
        {input,encoding:'utf8',env:{...process.env,NODE_OPTIONS:''}})
      assert.equal(result.status,status,result.stderr || result.stdout)
      return JSON.parse(result.stdout).diagnostics
    }
    assert.deepEqual(run('1',0),[])
    const issues = run('x => x',1)
    assert.equal(issues.length,1)
    const [issue] = issues
    assert.equal(issue.code,'SOURCE_ERROR')
    assert.equal(issue.line,depth+2)
    assert.equal(issue.column,7)
    assert.deepEqual(issue.span,{start:prefix.length+2,end:prefix.length+3})
    assert.equal(issue.message,'expected a new line, found =. Write x -> value, not =>.')
  })
}

test('syntax hints need no stack beyond the plain error at the depth limit',()=>{
  const cli = fileURLToPath(new URL('../cork',import.meta.url))
  const file = fileURLToPath(new URL('example.crk',import.meta.url))
  const source = (depth,value)=>'f : () -> Int\nf() = '+'x -> '.repeat(depth)+value
  function issue(depth,value) {
    const {stdout} = spawnSync(process.execPath,[cli,'check','--stdin',file,'--json'],
      {input:source(depth,value),encoding:'utf8',env:{...process.env,NODE_OPTIONS:''}})
    const {diagnostics} = JSON.parse(stdout)
    assert.equal(diagnostics.length,1)
    return diagnostics[0]
  }
  for (const [plain,hinted,at,message] of [
    ['map(xs, x y)','map(xs, x => x)',10,'expected ), found =. Write x -> value, not =>.'],
    ['if true 1','if true { 1 } else { 2 }',8,
      'expected then, found {. Cork has no braces around code. Write f(x) = value, if c then a else b, or do … end.']
  ]) {
    // Find the limit with the error that has no hint. It varies between
    // processes, so use a depth that succeeds five times and allow retries.
    let low = 1000, high = 8000
    assert.equal(issue(low,plain).code,'SOURCE_ERROR')
    while (high-low > 1) {
      const middle = (low+high) >> 1
      if (issue(middle,plain).code === 'SOURCE_ERROR') low = middle
      else high = middle
    }
    while (Array.from({length:5},()=>issue(low,plain)).some(({code})=>code !== 'SOURCE_ERROR')) low--
    let result
    for (let attempt=0;attempt<8 && result?.code !== 'SOURCE_ERROR';attempt++) result = issue(low,hinted)
    const {code,line,column,span,message:found} = result
    const start = source(low,'').length+at
    assert.deepEqual({code,line,column,span,message:found},
      {code:'SOURCE_ERROR',line:2,column:start-'f : () -> Int'.length,span:{start,end:start+1},message})
  }
})

// Compare with the compiler before hints moved out of the parser. CI checks out
// full history. The same input can overflow in one process and fit in another
// at its limit. Use a depth where develop succeeds every time, and let this
// compiler retry there. Losing a level fails every attempt.
test('nested programs and errors keep the depth of develop on the default stack',async t=>{
  const dir = mkdtempSync(join(tmpdir(),'cork-885bcdf-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const root = fileURLToPath(new URL('../../',import.meta.url))
  const archive = spawnSync('git',['archive','885bcdf54be82bd8a4c965cd8bd8bbd7105960f7','lang','package.json'],
    {cwd:root,maxBuffer:16*1024*1024})
  assert.equal(archive.status,0,String(archive.stderr))
  assert.equal(spawnSync('tar',['-xf','-','-C',dir],{input:archive.stdout}).status,0)
  function check(from,source) {
    return new Promise((done,failed)=>{
      const child = spawn(process.execPath,[join(from,'lang/cork'),'check','--stdin',join(from,'lang/checker/example.crk'),'--json'],
        {env:{...process.env,NODE_OPTIONS:''}})
      let text = ''
      child.stdout.on('data',part=>{ text += part })
      child.on('error',failed)
      child.on('close',()=>done(JSON.parse(text).diagnostics.map(({code,line,column})=>({code,line,column}))))
      child.stdin.end('f : () -> Int\nf() = '+source)
    })
  }
  const overflowed = issues=>issues.some(issue=>issue.code === 'COMMAND_ERROR')
  const nest = (open,value,close = '')=>depth=>open.repeat(depth)+value+close.repeat(depth)
  const results = await Promise.allSettled(Object.entries({
    lambdas:nest('x -> ','1'),bindings:nest('do\n_ = ','1','\n1\nend'),parentheses:nest('(','1',')'),
    negation:nest('(','- - 1',')'),calls:nest('g(','1',')'),
    'missing name':nest('x -> ','((@))'),'missing delimiter':nest('x -> ','map(xs, x y)')
  }).map(async ([name,source])=>{
    let low = 100, high = 9000
    while (high-low > 1) {
      const middle = (low+high) >> 1
      if (overflowed(await check(dir,source(middle)))) high = middle
      else low = middle
    }
    let expected, depth = low+1
    do {
      depth--
      expected = await Promise.all(Array.from({length:5},()=>check(dir,source(depth))))
    } while (expected.some(overflowed))
    let actual
    for (let attempt=0;attempt<8;attempt++) {
      actual = await check(root,source(depth))
      if (!overflowed(actual)) break
    }
    assert.deepEqual(actual,expected[0],name+' at depth '+depth)
  }))
  // Let every process finish before the directory is removed.
  const failed = results.filter(result=>result.status === 'rejected').map(result=>result.reason)
  if (failed.length) throw failed[0]
})

test('record braces survive the repair for a missing delimiter',()=>{
  for (const [signature,equation,missing] of [
    ['Row -> Row','f(r) { r | n: 1 }','='],
    ['Int -> Row','f(x) { n: x }','='],
    ['Bool -> Row','f(b) = if b { n: 1 } else { n: 2 }','then'],
    ['Row -> Row','f(r) = if true { # update\n r | n: 2 } else r','then']
  ]) {
    const prefix = 'type Row = { n: Int }\nf : '+signature+'\n'
    const source = prefix+equation
    const message = '3:'+(equation.indexOf('{')+1)+': expected '+missing+', found {'
    assert.equal(sourceTree(source).diagnostic,message)
    assert.throws(()=>parseTokens(tokenize(source)),{message})
    for (const read of [parse,check,format]) assert.throws(()=>read(source),{message})
    check(prefix+equation.replace('{',missing+' {'))
  }
})

test('all code block hints leave record prefixes and incomplete input alone',()=>{
  for (const prefix of ['f(n)','f = if b','f = match r','f = attempt','type Row']) {
    for (const record of ['{ n: 1 }','{ r | n: 1 }','{ # field\n type: Int }','{ n:','{ r |','{ n','{']) {
      const source = prefix+' '+record
      assert.match(sourceTree(source).diagnostic,/found \{$/,source)
    }
  }
})

test('habit hints require a matching grammar context and a valid binding name',()=>{
  for (const source of [
    'type Row = { let = Int }','type Row { n: Int }','f = { const = 1 }','f = { return = 1 }',
    'let # note','let\nx = 1','const 42 = 1','let Name = 1','let state = 1','let x',
    'f = do\n  let @ = 1\n  x\nend','f = do\n  const _ = 1\nend','f = do\n  return @\nend',
    'f = do\n  row.let x = 1\nend','f = do\n  row.return x\nend','f = call(let x = 1)',
    'f = do\n  n = let x = 1\nend','f = do\n  let "missing end\nend','f = do\n  x = > x\nend',
    'type Row = { x => Int }','f = race do\n  let x = 1\n  2\nend','f = do\n  return x = 1\nend',
    'f = ((x)) => x','f = (row.x) => x','f = (x, 1) => x','f = (x + y) => x','f = g(x) => x',
    'f = map(xs, (x) = > x)','f = do\n  Some(x) => x\nend','f = do\n  (x, (y)) => x\nend',
    'f = do\n  let x: Int => n\nend','f = do\n  let x: Int\nend','let x: Int = n'
  ]) {
    const {diagnostic} = sourceTree(source)
    assert.doesNotMatch(diagnostic,/Cork has no|Write x ->|\n/,source)
    assert.throws(()=>parse(source),{message:diagnostic},source)
  }
  check('type Row = { let: Int, const: Int, return: Int }')
  check('identity : () -> (Int -> Int)\nidentity() = do\n  x -> x\nend')
})

test('only the original diagnostic determines classification and structured remedies',()=>{
  const source = 'x', file = 'Main.crk', [at] = tokenize(source)
  function report(message,hint) {
    try { error(at,message,undefined,hint ? message+'. '+hint : message) }
    catch (e) { return explain(file+':'+e.message,file,'check',1,e,()=>source) }
  }
  for (const message of ['expected a name','missing end']) {
    const hint = 'unknown type Foo, missing end, unfilled hole ?x'
    const original = report(message)
    assert.deepEqual(report(message,hint),{...original,message:message+'. '+hint})
  }
})
