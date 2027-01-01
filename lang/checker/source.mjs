import { appendAll } from './arrays.mjs'

export function error(at, message, details, display = message) {
  const err = new SyntaxError(`${at.line}:${at.column}: ${display}`)
  if (display !== message) Object.defineProperty(err,'diagnosticMessage',{value:message})
  err.offset = at.start
  err.node = at
  err.details = details
  throw err
}

// Literal escapes are Cork syntax, including \# and \u{...}, not JSON.
export function textValue(literal) {
  const escapes = {n:'\n',r:'\r',t:'\t'}
  return literal.slice(1,-1).replace(/\\(u\{([0-9a-fA-F]+)\}|.)/gu,
    (_,c,hex) => hex ? String.fromCodePoint(parseInt(hex,16)) : escapes[c] ?? c)
}

export const reserved = new Set(`and attempt attempts cleanup contract do else end ensure error expect
export fail fails false for foreign given if implement import integration
interface law match module needs not opaque or parallel provider race
retry service state succeeds test then true type when with`.split(/\s+/))

const lexeme = /[ \t]+|#[^\r\n]*|\r?\n|[A-Za-z]\w*|\d+(?:\.\d+)?d?|"(?:[^"\\\r\n]|\\[^\r\n])*"?|->|==|!=|<=|>=|<>|\|>|\/\/|\.\.|[^]/gu
const continuation = new Set('= -> , . : + - * // / % <> == != < > <= >= and or not |> then else if fail when given needs fails with for expect'.split(' '))
const before = new Set(['then','else','needs','fails','given','|>','cleanup','end'])
const opens = new Set(['(','[','{'])
const closes = new Set([')',']','}'])

function validateText(t) {
  if (!/^"(?:[^"\\\x00-\x1f\x7f]|\\(?:[nrt"\\#]|u\{[a-fA-F0-9]+\}))*"$/u.test(t.text))
    error(t,'invalid escape, control character or unterminated Text')
  for (const [s,hex] of t.text.matchAll(/\\u\{([a-fA-F0-9]+)\}|\\.|#\{/gu)) {
    if (s === '#{') error(t,'use "n = " <> show(n) for interpolation')
    const n = parseInt(hex,16)
    if (hex?.length > 6 || n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff)) error(t,'invalid Unicode scalar')
  }
}

// Share one collector across a project's entry graphs. The loader supplies
// the physical path and the validated tokens before splitting nested modules.
export function textWarnings() {
  const seen = new Set(), warnings = []
  function scan(path,file,tokens) {
    if (seen.has(path)) return
    seen.add(path)
    for (const t of tokens) {
      if (!t.text.startsWith('"')) continue
      const value = textValue(t.text)
      // Any closing brace after the first qualifying prefix suffices. Never
      // search the same suffix again for each unclosed prefix.
      const start = value.search(/\$\{\s*[A-Za-z_]/)
      if (start < 0 || !value.includes('}',start)) continue
      warnings.push({code:'TEXT_INTERPOLATION',message:`warning: ${file}:${t.line}:${t.column}: Text has no interpolation, so \${…} stays as written. Join with <> and show(value).`})
    }
  }
  return {scan,warnings}
}

// Store every token including trivia, indexed by half-open UTF-8 byte span.
export function tokenize(source) {
  const all = []
  let line = 1, column = 1, start = 0
  for (const [text] of source.matchAll(lexeme)) {
    const end = start + Buffer.byteLength(text)
    const kind = /^\r?\n$/.test(text) ? 'newline' : /^[ \t]/.test(text) ? 'space'
      : text.startsWith('#') ? 'comment' : 'token'
    all.push({ text, kind, start, end, line, column, index:all.length })
    start = end
    if (kind === 'newline') { line++; column = 1 }
    else column += [...text].length
  }
  all.push({ text:'<eof>', kind:'eof', start, end:start, line, column, index:all.length })
  return all
}

export function layout(all) {
  const out = [], stack = []
  let prev, newline, signature = false
  for (const t of all) {
    if (t.kind === 'newline') newline = t
    if (t.kind !== 'token' && t.kind !== 'eof') continue
    const s = t.text
    if (s.startsWith('"')) validateText(t)
    if (s === '\r') error(t,'expected LF or CRLF')
    const top = stack.at(-1)
    const block = top === 'do' || top === 'module'
    const field = prev?.text === '.' || (top === '{' && all.slice(t.index+1,t.index+3).find(x => x.kind === 'token')?.text === ':')
    if (field) t.field = true
    if (newline && prev && (!top || block) &&
        (prev.field || !continuation.has(prev.text)) && !before.has(s) &&
        (prev.text !== 'do' || prev.field) && s !== '<eof>') {
      out.push({ ...newline, text:'\n' })
      signature = false
    }
    if (s === ':' && (!top || block)) signature = true
    if (s === '=') signature = false
    if (opens.has(s)) stack.push(s)
    else if (closes.has(s)) stack.pop()
    else if (!field && s === 'do') {
      if (signature && top === '(' && ['(',',',':'].includes(prev?.text)) t.marker = true
      else { stack.push('do'); signature = false }
    } else if (!field && s === 'module') {
      stack.push('module')
    } else if (!field && (s === 'end' || s === 'cleanup')) {
      if (top !== 'do' && !(s === 'end' && top === 'module'))
        error(t,`unexpected ${s} without opener. if … then … else has no end`)
      stack.pop()
    }
    out.push(t)
    prev = t
    newline = null
  }
  return out
}

export function printSource(node) {
  return node.children ? node.children.map(printSource).join('') : node.text
}

export function production(kind, tokens, start, stop, nested = []) {
  const children = []
  let cursor = start
  for (const n of nested) {
    appendAll(children,tokens.slice(cursor,n.first))
    children.push(n)
    cursor = n.stop
  }
  appendAll(children,tokens.slice(cursor,stop))
  return { kind, first:start, stop, start:tokens[start].start,
    end:tokens[stop].start, children }
}
