import { error, tokenize, layout, reserved, production } from './source.mjs'
export { error, printSource } from './source.mjs'

const precedence = { or:1, and:2, '==':3, '!=':3, '<':3, '>':3, '<=':3, '>=':3,
  '+':4, '-':4, '<>':4, '*':5, '//':5, '/':5, '%':5 }

export function parse(source) {
  return parseTokens(tokenize(source))
}

// The last missing token. Parsing is synchronous, so the caller that catches
// its error reads it before another parse starts.
let failure

// Add a hint to a parser error. Call this outside read(), whose stack frame
// stays in place while the parser recurses. The hint still sees the position
// where parsing stopped.
function explained(e) {
  const last = failure
  failure = undefined
  // The parser may have recovered from that failure and stopped elsewhere.
  if (!(e instanceof SyntaxError) || !last || e.node !== last.at ||
      e.message !== `${last.at.line}:${last.at.column}: ${last.message}`) return e
  const hint = last.hint?.()
  try {
    error(last.at,last.message,undefined,last.message.replaceAll('\n','a new line') + (hint ? '. '+hint : ''))
  } catch (explanation) { return explanation }
}

export function parseTokens(tokens) {
  try {
    // Reuse the parameter. Another local would take stack from the parser.
    tokens = read(layout(tokens))
    // A pattern the parser tried and abandoned can leave a record behind.
    failure = undefined
    return tokens
  } catch (e) { throw explained(e) }
}

export function sourceTree(source, {recover = true} = {}) {
  const tokens = tokenize(source)
  const parts = []
  let items, diagnostic
  try { items = read(layout(tokens),tokens,parts) }
  catch (caught) {
    const e = explained(caught)
    if (!(e instanceof SyntaxError)) throw e
    if (!recover) {
      Object.defineProperty(e,'source',{value:source,writable:true})
      throw e
    }
    diagnostic = e.message
    parts.push(errorPart(tokens,parts))
  }
  failure = undefined
  const tree = production('File',tokens,0,tokens.length-1,parts)
  return { ...tree, items, diagnostic }
}

function errorPart(tokens, parts) {
  return production('Error',tokens,parts.at(-1)?.stop || 0,tokens.length-1)
}

const arrowHint = 'Write x -> value, not =>.'
const bindingName = text => /^[a-z]\w*$/.test(text) && !reserved.has(text)

function read(tokens, raw, parts) {
  let i = 0
  const at = () => tokens[i]
  const peek = (n = 0) => tokens[i+n]?.text
  const eat = text => peek() === text && !!tokens[i++]
  const fatArrow = (j = i) => tokens[j]?.text === '=' && tokens[j+1]?.text === '>' && tokens[j].end === tokens[j+1].start
  function bracesHint() {
    if (peek() !== '{') return
    // Layout removes trivia. Record fields (including reserved names) start
    // with name ':' and updates with name '|'. Leave unfinished prefixes alone.
    if (peek(1) === '<eof>' || peek(1) !== '}' && [':','|','<eof>'].includes(peek(2))) return
    return 'Cork has no braces around code. Write f(x) = value, if c then a else b, or do … end.'
  }
  function bindingHint(pos, local = false) {
    if (!['let','const'].includes(pos.text) || pos.line !== at().line || !bindingName(peek())) return
    const equal = local && peek(1) === ':' && /^[A-Z]/.test(peek(2)) ? 3 : 1
    if (peek(equal) === '=' && !fatArrow(i+equal))
      return 'Cork has no '+pos.text+'. Write x = value inside do … end.'
  }
  // Grouping can hide nested parentheses in the AST. Require a flat list
  // of parameter names before suggesting a lambda for a group or pattern.
  function parenthesizedParams(end = i) {
    if (tokens[end-1]?.text !== ')') return false
    let j = end-2
    if (tokens[j]?.text === '(') return true
    while (bindingName(tokens[j]?.text) || tokens[j]?.text === '_') {
      if (tokens[j-1]?.text === '(') return true
      if (tokens[j-1]?.text !== ',') break
      j -= 2
    }
    return false
  }
  function lambdaHint(value) {
    if (!fatArrow()) return
    if (value?.kind === 'ref' && !value.grouped && bindingName(value.id)) return arrowHint
    if ((value?.grouped || value?.kind === 'pair' || value?.type === 'Unit') && parenthesizedParams()) return arrowHint
  }
  function lineHint(item, steps) {
    if (item.kind === 'bind') return lambdaHint(item.value)
    const value = item.kind === 'eq' ? item.body : item
    if (peek() === '=') return lambdaHint(value)
    if (value.kind !== 'ref' || value.grouped || !steps && item.kind !== 'eq') return
    if (value.id === 'return' && value.line === at().line && peek(1) !== '=' &&
        (bindingName(peek()) || /^[A-Z0-9"]/.test(peek()) || ['true','false','if','match','do','[','{'].includes(peek())))
      return 'Cork has no return. The last expression is the result.'
    if (steps) return bindingHint(value,true)
  }
  // The parser can be at its depth limit here. Record the hint's inputs and
  // throw. explained() works out the hint after the recursion unwinds.
  function take(text, hint) {
    if (eat(text)) return
    failure = {at:at(),message:`expected ${text}, found ${peek()}`,hint:text === '->' ? missingArrow : hint}
    error(at(),failure.message)
  }
  // Keep these closures out of the recursive functions, where they would take
  // stack space at every level.
  function takeLine(items, steps) {
    take('\n',()=>lineHint(items.at(-1),steps))
  }
  function takeClose(items) {
    take(')',()=>lambdaHint(items.at(-1)))
  }
  function missingArrow() {
    if (fatArrow()) return arrowHint
  }
  function name(re = /^[a-zA-Z]/) {
    if (reserved.has(peek()) && !at().field && !['true','false','state'].includes(peek())) error(at(),'reserved name ' + peek())
    if (!re.test(peek())) error(at(), 'expected a name')
    return tokens[i++].text
  }
  const upper = () => name(/^[A-Z]/)
  function lower() {
    if (reserved.has(peek()) && !at().field) error(at(),'reserved name ' + peek())
    return name(/^[a-z]/)
  }
  function qualified(member = upper) {
    let prefix = ''
    while (/^[A-Z]/.test(peek()) && peek(1) === '.') {
      prefix += upper() + '.'
      take('.')
    }
    return prefix + member()
  }
  function constraint() {
    const pos = at(), id = qualified()
    take('(')
    const t = type()
    take(')')
    return { ...pos, id, type:t }
  }
  const given = () => eat('given') ? commas(constraint) : []
  function fields(read) {
    const xs = commas(() => {
      const pos = at(), id = lower()
      take(':')
      return { ...pos, id, value:read() }
    })
    take('}')
    return xs
  }
  function list(read) {
    const items = []
    let tail
    if (!eat(']')) {
      items.push(read())
      while (eat(',')) {
        if (eat('..')) { tail = read(); break }
        items.push(read())
      }
      take(']')
    }
    return { items, tail }
  }
  function commas(read) {
    const xs = [read()]
    while (eat(',')) xs.push(read())
    return xs
  }
  function nonempty(read) {
    const xs = commas(read)
    take(')')
    return xs
  }
  function group(read) {
    if (eat(')')) return []
    const xs = commas(read)
    takeClose(xs)
    return xs
  }
  function members(allowed,empty = false) {
    const items = lines(declaration)
    if (!empty && !items.length) error(tokens[i-1],'expected a member')
    for (const item of items) if (!allowed.includes(item.kind)) error(item,'unexpected ' + item.kind)
    return items
  }
  function nextLine(items, end = 'end', steps = false) {
    if (!items.length) eat('\n')
    else if (peek() !== end) takeLine(items,steps)
    if (eat(end)) return false
    if (peek() === '<eof>') error(at(), `missing ${end}`)
    return true
  }
  function lines(read, end) {
    const xs = []
    while (nextLine(xs,end)) xs.push(read())
    return xs
  }
  function moduleHeader() {
    const pos = at()
    take('module')
    const id = upper()
    take('export')
    const entries = eat('(') ? group(() => {
      const id = /^[A-Z]/.test(peek()) ? upper() : lower()
      const expose = /^[A-Z]/.test(id) && eat('(')
      if (expose) { take('..'); take(')') }
      if (!eat('needs')) return { id, expose }
      const bound = tokens[i-1]
      if (/^[A-Z]/.test(id)) error(bound,'needs applies only to value exports')
      const needs = eat('(') ? group(()=>qualified()) : [qualified()]
      return { ...bound, id, expose, needs }
    }) : null
    if (!entries) error(pos,'expected exports')
    return { ...pos, kind:'module', id, entries }
  }
  function moduleBody(top) {
    const xs = []
    eat('\n')
    while (!eat('end')) {
      if (peek() === '<eof>') {
        if (top) break
        error(at(),'missing end')
      }
      xs.push(declaration())
      if (peek() !== 'end' && peek() !== '<eof>') takeLine(xs)
    }
    return xs
  }
  function topLevel() {
    if (peek() === 'module') {
      const header = moduleHeader()
      const items = moduleBody(true)
      if (peek() !== '<eof>') error(at(),'expected end of file')
      items.unshift(header)
      return items
    }
    return lines(declaration,'<eof>')
  }
  function parameter() {
    const pos = at()
    const label = peek(1) === ':' ? lower() : null
    if (label) take(':')
    const block = eat('do')
    const t = type()
    if (block && t.name !== 'Fn') error(pos, 'block parameter requires an arrow')
    return { ...pos, label, block, type:t }
  }
  function type(signature = false) {
    const pos = at()
    let params
    if (eat('(')) {
      params = group(() => signature ? parameter() : { type:type() })
    } else {
      const id = /^[A-Z]/.test(peek()) ? qualified() : lower()
      const args = []
      if (eat('(')) {
        if (/^[A-Z]/.test(id) && eat('_')) args.push({ ...tokens[i-1], name:'_', args:[] })
        else args.push(type())
        while (eat(',')) args.push(type())
        take(')')
      }
      params = [{ type:{ ...pos, name:id, args } }]
    }
    if (eat('->')) return { ...pos, name:'Fn', params, args:[...params.map(p => p.type), type()] }
    if (params.some(p => p.block || p.label)) error(pos, 'expected signature arrow')
    if (params.length === 1) return params[0].type
    if (params.length !== 2) error(pos, 'expected arrow or pair')
    return { ...pos, name:'Pair', args:params.map(p => p.type) }
  }
  function pattern() {
    const pos = at()
    if (eat('{')) {
      const fs = fields(pattern)
      return { ...pos, name:'{}', fields:fs, args:fs.map(f => f.value) }
    }
    if (eat('[')) {
      const {items,tail} = list(pattern)
      return items.reduceRight((rest,head) => ({ ...pos,name:'::',args:[head,rest] }),tail || { ...pos,name:'[]',args:[] })
    }
    if (eat('-')) {
      pos.prefix = true
      return { ...pos, name:'-' + name(/^\d/), args:[] }
    }
    if (eat('(')) {
      const args = group(pattern)
      if (!args.length) return { ...pos,name:'()',args:[] }
      if (args.length !== 2) error(pos, 'expected pair pattern')
      return { ...pos, name:'Pair', args }
    }
    if (peek() === 'state' && !at().field) error(at(),'reserved name state')
    const id = /^[A-Z]/.test(peek()) ? qualified() : name(/^[a-z_0-9"]/)
    return { ...pos, name:id, args:/^[A-Z]/.test(id) && eat('(') ? nonempty(pattern) : [] }
  }
  function bindingEquals(hint) {
    const arrow = fatArrow()
    take('=')
    if (!arrow) return
    // A step consumes the '=' as a binding. Keep the error on the unexpected '>'.
    failure = {at:at(),message:'expected a name',hint}
    error(at(),failure.message)
  }
  function step() {
    const pos = at()
    if (eat('expect')) {
      const value = expr()
      const failure = eat('fails') ? pattern() : null
      return { ...pos, kind:'expect', value, failure, succeeds:!failure && eat('succeeds') }
    }
    if (['(','[','{'].includes(peek()) || /^[A-Z]/.test(peek())) {
      const start = i
      let pat
      try { pat = pattern() } catch (e) { if (!(e instanceof SyntaxError)) throw e }
      if (pat && peek() === '=') {
        bindingEquals(()=>pos.text === '(' && parenthesizedParams(i-1) && arrowHint)
        return { ...pos, kind:'bind', pat, value:expr() }
      }
      i = start
    }
    if (peek(1) === '=' || peek(1) === ':') {
      if (peek() === '_' && peek(1) === ':') error(at(),'expected named binding')
      const id = eat('_') ? '_' : lower()
      const annotation = eat(':') ? type() : null
      bindingEquals(()=>!annotation && arrowHint)
      return { ...pos, kind:'bind', id, annotation, value:expr() }
    }
    return expr()
  }
  function body(end = 'end', checks = false) {
    const pos = at()
    take('do', bracesHint)
    // Finish separator and hint checks before recursing into each step.
    const steps = []
    while (nextLine(steps,end,true)) {
      const leading = tokens[i-1]?.text === '\n' && Object.hasOwn(precedence,peek())
      if (leading && peek() !== '-') error(at(),'move the operator to the end of the previous line')
      if (peek() === 'expect' && !checks) error(at(),'expect outside test or law')
      const item = step()
      if (leading && peek() === '\n') error(item,'leading operator after complete step. Move the operator to the end of the previous line')
      steps.push(item)
    }
    if (!steps.length || (!checks && steps.at(-1).kind === 'bind')) error(pos, 'expected final expression')
    return { ...pos, kind:'body', steps }
  }
  function arg() {
    const pos = at()
    const label = peek(1) === ':' ? lower() : null
    if (label) take(':')
    const start = at()
    const arg = { ...expr(), label }
    // A call expression points at '(', while a label fix needs the first token.
    Object.defineProperty(arg,'argument',{value:{pos,start}})
    return arg
  }
  function supply() {
    return commas(() => {
      const pos = at()
      const service = qualified()
      take('=')
      return { ...pos, service, provider:qualified(lower) }
    })
  }
  function atom() {
    const pos = at()
    const node = (kind, fields) => ({ ...pos, kind, ...fields })
    if (peek() === 'transaction' && /^[a-z]/.test(peek(1)) && !reserved.has(peek(1)) && peek(2) === 'do') {
      take('transaction')
      return node('transaction',{ transaction:lower(),body:body() })
    }
    if (peek() === 'do') return body()
    if (eat('with')) return node('with', { bindings:supply(), body:body() })
    if (eat('attempt')) return node('attempt', { body:body() })
    if (eat('ensure')) {
      let acquire
      if (peek() !== 'do') {
        const id = lower()
        take('=')
        acquire = { id, value:expr() }
      }
      const main = body('cleanup')
      const status = lower()
      return node('ensure', { acquire, main, status, cleanup:body() })
    }
    if (eat('retry')) {
      take('('); take('attempts'); take('(')
      if (!/^[1-9]\d*$/.test(peek())) error(at(), 'expected positive attempts')
      const count = tokens[i++].text
      take(')')
      let delay
      if (eat(',')) { take('delay'); take(':'); delay = expr() }
      take(')')
      return node('retry', { count, delay, body:body() })
    }
    if (eat('race') || eat('parallel')) {
      take('do')
      const branches = lines(() => expr())
      if (branches.length < 2) error(pos, 'expected two or more branches')
      return node(pos.text, { branches })
    }
    if (eat('if')) {
      const test = expr()
      take('then', bracesHint)
      const yes = expr()
      take('else')
      return node('if', { test, branches:[yes, expr()] })
    }
    if (eat('match')) {
      const value = expr()
      take('do', bracesHint)
      const arms = lines(() => {
        const pat = pattern()
        take('->')
        return { pat, value:expr() }
      })
      if (!arms.length) error(pos,'empty match')
      return node('match', { value, arms })
    }
    if (eat('fail')) return node('fail', { value:expr() })
    if (eat('[')) return node('list', list(() => expr()))
    if (eat('{')) {
      let base
      if (peek(1) === '|') { base = lower(); take('|') }
      return node('record',{ base, fields:fields(() => expr()) })
    }
    if (eat('?')) return node('hole',{ id:lower() })
    if (eat('not') || eat('-')) {
      pos.prefix = true
      return node('unary',{ op:pos.text, value:expr(pos.text === '-' ? 6 : 3) })
    }
    if (eat('(')) {
      if (peek() === ')' && peek(1) === '->') {
        i += 2
        return node('lambda',{ params:[], body:expr() })
      }
      if (/^[a-z_]/.test(peek())) {
        let j = i
        while (tokens[j+1]?.text === ',' && /^[a-z_]/.test(tokens[j+2]?.text)) j += 2
        if (tokens[j+1]?.text === ')' && tokens[j+2]?.text === '->') {
          const params = group(() => eat('_') ? '_' : lower())
          take('->')
          return node('lambda',{ params, body:expr() })
        }
      }
      const items = group(() => expr())
      if (!items.length) return node('literal', { type:'Unit' })
      if (items.length === 1) return { ...items[0], grouped:true }
      if (items.length === 2) return node('pair', { items })
      error(pos, 'expected pair')
    }
    if (/^("|\d|true$|false$)/.test(peek())) {
      i++
      return node('literal', { type:pos.text.startsWith('"') ? 'Text' : /^\d/.test(pos.text) ? pos.text.endsWith('d') ? 'Decimal' : pos.text.includes('.') ? 'Float' : 'Int' : 'Bool' })
    }
    if (peek(1) === '->' && /^[a-z_]/.test(peek())) {
      const id = eat('_') ? '_' : lower()
      take('->')
      return node('lambda',{ params:[id],body:expr() })
    }
    let id = qualified(name)
    if (id === 'state' && eat('.')) id += '.' + qualified(name)
    if (id === 'Clock.timeout') {
      take('(')
      const duration = expr()
      take(')')
      return node('timeout', { duration, body:body() })
    }
    return node('ref', { id })
  }
  function expr(min = 0) {
    if (min > 2 && peek() === 'not') error(at(),'parenthesize not')
    let x = atom()
    if (!x.grouped && ['lambda','if','fail'].includes(x.kind)) {
      if (min) error(x,'parenthesize the operand')
      return x
    }
    let piped = false
    while (true) {
      if (piped && peek() !== '|>') return x
      if (eat('.')) x = { ...tokens[i-1], kind:'select', value:x, field:name() }
      else if (eat('(')) x = { ...tokens[i-1], kind:'call', callee:x, args:group(arg) }
      else if (!min && eat('|>')) {
        piped = true
        const callee = atom()
        if (callee.grouped || callee.kind !== 'ref') error(callee,'expected pipeline name')
        take('(')
        x = { ...callee, kind:'call', callee, args:[x, ...group(arg)] }
      } else {
        const op = peek()
        const rank = Object.hasOwn(precedence, op) && precedence[op]
        if (!rank || rank < min) return x
        if (rank === 3 && !x.grouped && x.kind === 'binary' && precedence[x.op] === 3) error(at(),'chained comparison')
        const pos = tokens[i++]
        x = { ...pos, kind:'binary', op, left:x, right:expr(rank+1) }
      }
    }
  }
  const tableName = () => qualified(lower)
  function declaration() {
    const pos = at()
    if (peek() === 'module') {
      const header = moduleHeader()
      header.items = moduleBody(false)
      return header
    }
    if (eat('import')) {
      const id = qualified()
      const entries = eat('(') ? group(() => {
        const id = /^[A-Z]/.test(peek()) ? upper() : lower()
        const expose = /^[A-Z]/.test(id) && eat('(')
        if (expose) { take('..'); take(')') }
        return { id, expose }
      }) : null
      if (entries?.length === 0) error(pos,'empty import list')
      return { ...pos,kind:'import',id,entries }
    }
    if (peek() === 'uses' && /^[A-Z]/.test(peek(1))) {
      take('uses')
      return { ...pos,kind:'uses',ids:commas(() => qualified()) }
    }
    // Contextual forms keep existing functions such as transaction(n) legal.
    if (peek() === 'owns' && peek(1) === 'table') {
      take('owns'); take('table')
      const d = { ...pos,kind:'table',id:lower() }
      if (eat(':')) {
        tokens[i-1].signature = true
        d.row = upper()
      }
      if (eat('fails')) d.fails = commas(qualified)
      return d
    }
    if (peek() === 'publishes' && peek(1) === 'view') {
      take('publishes'); take('view')
      return { ...pos,kind:'view',id:lower(),from:eat('from') ? tableName() : null }
    }
    if (peek() === 'migration' && /^[a-zA-Z]/.test(peek(1))) {
      take('migration')
      const table = tableName()
      if (!/^[1-9]\d*$/.test(peek()) || !Number.isSafeInteger(Number(peek())))
        error(at(),'expected positive migration version')
      return { ...pos,kind:'migration',table,version:Number(tokens[i++].text),body:body() }
    }
    if (peek() === 'transaction' && /^[a-z]/.test(peek(1))) {
      take('transaction')
      const transaction = lower()
      take('(')
      return { ...pos,kind:'transactionDecl',transaction,tables:nonempty(tableName) }
    }
    if (eat('foreign')) {
      const path = name(/^"/)
      take('do')
      return { ...pos,kind:'foreign',path,methods:members(['sig']) }
    }
    if (eat('interface')) {
      const id = upper()
      take('(')
      const variable = lower()
      take(')')
      const parents = given()
      take('do')
      return { ...pos,kind:'interface',id,variable,parents,methods:members(['sig','law']) }
    }
    const opaque = eat('opaque')
    if (opaque || peek() === 'type') {
      take('type')
      const id = upper()
      const vars = eat('(') ? nonempty(lower) : []
      if (eat('=')) {
        take('{')
        return { ...pos,kind:'data',opaque,id,vars,fields:fields(() => type()),constructors:[] }
      }
      take('do')
      const constructors = lines(() => {
        const where = at()
        const id = upper()
        return { ...where, id, args:eat('(') ? nonempty(() => type()) : [] }
      })
      if (!constructors.length) error(pos,'expected constructor')
      return { ...pos, kind:'data', opaque, id, vars, constructors }
    }
    if (eat('implement')) {
      const id = qualified()
      take('(')
      const head = type(), target = head.name
      take(')')
      const requirements = given()
      take('do')
      return { ...pos, kind:'impl', id, target, head, requirements, methods:members(['eq'],true) }
    }
    if (eat('law')) {
      const title = name(/^"/)
      take('for')
      const params = commas(() => {
        const id = lower()
        take(':')
        return { id, type:type() }
      })
      const filter = eat('when') ? expr() : null
      return { ...pos, kind:'law', params, title, filter, body:body('end',true) }
    }
    const integration = eat('integration')
    if (eat('contract')) {
      const id = qualified()
      take('with')
      return { ...pos, kind:'contract', integration, id, bindings:supply() }
    }
    if (integration || peek() === 'test') {
      take('test')
      const title = name(/^"/)
      const bindings = eat('with') ? supply() : []
      return { ...pos, kind:'test', integration, title, bindings, body:body('end',true) }
    }
    if (eat('error')) return { ...pos, kind:'error', id:upper(), args:eat('(') ? nonempty(() => type()) : [] }
    if (eat('provider')) {
      const id = lower()
      take(':')
      tokens[i-1].signature = true
      const service = qualified()
      const needs = eat('needs') ? commas(qualified) : []
      take('do')
      let state
      if (eat('state')) {
        take(':')
        tokens[i-1].signature = true
        const t = type()
        take('=')
        state = { type:t, value:expr() }
        take('\n')
      }
      return { ...pos, kind:'provider', id, service, needs, state, methods:members(['eq']) }
    }
    if (eat('service')) {
      const id = upper()
      take('do')
      return { ...pos, kind:'service', id, methods:members(['sig','law']) }
    }
    const id = lower()
    if (eat(':')) {
      tokens[i-1].signature = true
      const t = type(true)
      const requirements = given()
      const needs = eat('needs') ? commas(qualified) : []
      const fails = eat('fails') ? commas(qualified) : []
      return { ...pos, kind:'sig', id, type:t, requirements, needs, fails }
    }
    const params = eat('(') ? group(pattern) : null
    take('=', params ? bracesHint : ()=>bindingHint(pos))
    return { ...pos, kind:'eq', id, params, body:expr() }
  }
  const stack = []
  function trace(kind,read) {
    return (...args) => {
      const start = at().index
      const nested = []
      stack.push(nested)
      let result
      try { result = read(...args) } finally { stack.pop() }
      const stop = tokens[i-1].index+1
      const parent = stack.at(-1) || parts
      while (parent.length && parent.at(-1).first >= start) parent.pop()
      parent.push(production(result?.kind || kind,raw,start,stop,nested.filter(n => n.stop <= stop)))
      return result
    }
  }
  if (parts) {
    declaration = trace('item',declaration)
    moduleHeader = trace('module',moduleHeader)
    expr = trace('expression',expr)
    pattern = trace('pattern',pattern)
    type = trace('type',type)
    step = trace('step',step)
    body = trace('body',body)
  }
  const items = topLevel()
  if (!items.length) error(tokens[0],'expected a declaration')
  return items
}
