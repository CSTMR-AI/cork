import { tokenize } from './source.mjs'

function distance(a,b) {
  // Small bounded spelling comparison, including adjacent transpositions.
  if (Math.abs(a.length-b.length) > 3 || a.length > 128) return Infinity
  const rows = [Array.from({length:b.length+1},(_,i)=>i)]
  for (let i=1;i<=a.length;i++) {
    const row = [i]
    for (let j=1;j<=b.length;j++) {
      row[j] = Math.min(rows[i-1][j]+1,row[j-1]+1,rows[i-1][j-1]+Number(a[i-1] !== b[j-1]))
      if (i>1 && j>1 && a[i-1] === b[j-2] && a[i-2] === b[j-1])
        row[j] = Math.min(row[j],rows[i-2][j-2]+1)
    }
    rows.push(row)
  }
  return rows.at(-1).at(-1)
}

export function alternatives(actual,names) {
  const options = names.map(name=>({name,rank:Math.min(distance(actual,name),distance(actual,name.split('.').at(-1)))}))
  return options.filter(o=>o.rank <= Math.min(3,Math.ceil(actual.length/3)))
    .sort((a,b)=>a.rank-b.rank || a.name.length-b.name.length || a.name.localeCompare(b.name)).slice(0,3)
}

const hints = [
  [/unfilled hole \?(\w+)/,'UNFILLED_HOLE',m=>'Inspect the required expression with cork hole '+m[1]+' FILE.'],
  [/unknown (type|service|error) /,'UNKNOWN_DECLARATION',()=> 'Check visible names with cork explore and qualify imported types and services.'],
  [/unknown or private/,'PRIVATE_NAME',()=> 'Check the defining module’s export list. Use T(..) to expose its representation.'],
  [/cannot find module/,'MODULE_NOT_FOUND',()=> 'Check the filename, letter case and module paths in crk.json.'],
  [/expected callable with/,'CALL_ARITY',()=> 'Use cork show to check the parameter count. A pipeline supplies its first argument.'],
  [/expected preceding signature/,'MISSING_SIGNATURE',()=> 'Add a type signature immediately above the first equation. For example, double : Int -> Int before double(x) = x + x. Choose types that match your contract.'],
  [/expected unique record/,'AMBIGUOUS_RECORD',()=> 'Give the record a specific type using a typed binding.'],
  [/ambiguous type/,'AMBIGUOUS_TYPE',()=> 'Annotate a binding or the surrounding result to determine the type.'],
  [/non-exhaustive|missing pattern/,'NON_EXHAUSTIVE',()=> 'Cover the remaining constructors or input shapes.'],
  [/ordinary callback|effectful function requires/,'IMPURE_CALLBACK',()=> 'Use a do parameter for effects, such as each instead of map.'],
  [/block cannot escape/,'BLOCK_ESCAPE',()=> 'Call or forward the block inside the declaring call. Blocks cannot be retained.'],
  [/expected arrow or pair|block parameter/,'SIGNATURE_SYNTAX',()=> 'Use () -> T for a nullary function or (A, do B -> C) -> D for a block parameter.'],
  [/unexpected end without opener/,'UNEXPECTED_END',()=> 'Only a do block needs end. A single if expression ends after its else branch.'],
  [/missing end/,'MISSING_END',()=> 'Close the corresponding do block with end.'],
  [/expected nonzero Int literal divisor/,'DIVISOR',()=> 'Use div or mod with a variable divisor and handle None.']
]

// The card is unavailable until the whole project checks. Preserve the
// checker's diagnostic and offer a boundary repair even for linker errors.
function cardRepair({code,message,view,owner},node) {
  // Close spellings replace these two once the source has been read.
  // The message has the public spelling. actual can be a linked identifier.
  // A note about a hidden Prelude name can follow it.
  const unknown = message.match(/^unknown (?:name|field) (\S+)/)?.[1]
  if (unknown && code === 'UNKNOWN_NAME') return unknown.includes('.') ?
    'Check the qualifier and use a declared method or exported value in place of '+unknown+'.' :
    'Declare '+unknown+' in scope or use a qualified name from an imported module.'
  // Do not list the fields. The record can be hidden from the public card.
  if (unknown && code === 'UNKNOWN_FIELD') return 'Replace '+unknown+' with a declared field of this record or remove it.'
  if (code === 'TABLE_OWNERSHIP') return view ? 'Read through '+view+' or move the write into '+owner+'.' :
    'Publish a read-only view or move the operation into '+owner+'.'
  if (code === 'READ_ONLY_VIEW') return 'Move the write into the table owner '+owner+' and export a function for it.'
  if (code === 'CAPABILITY_EXCEEDED') return 'Remove the ungranted service dependency or review and widen the export bound.'
  const representation = message.match(/^hidden or unavailable representation (\w+)$/)
  if (representation) {
    const name = representation[1]
    const action = node?.kind === 'module' ? 'Export' : 'Import'
    return action+' the bare type '+name+' instead of '+name+'(..), or remove the entry if the type is unavailable.'
  }
  if (/^hidden record /.test(message)) return 'Use the defining module’s exported operations to construct or inspect this record.'
  const missing = message.match(/^unknown or private name (\w+)$/)
  if (missing && node?.kind === 'module')
    return 'Declare '+missing[1]+' in this module or remove it from the export list.'
  if (code === 'PRIVATE_NAME' || /^(cannot (?:import|re-export) private module|public signature mentions private) /.test(message))
    return 'Use a public export or add the intended name to its owner’s export list.'
  if (/^needs (applies only to|requires a) .*export/.test(message))
    return 'Remove the needs clause or put it on an exported function or value.'
  if (/^undeclared dependency /.test(message)) return 'Add the imported module to uses or remove the import.'
  if (/^declared dependency .*behind a qualifier/.test(message)) return 'Remove the import list and qualify references with the module name.'
  if (/^import cycle /.test(message)) return 'Remove a cyclic reference or move the shared declarations into a separate module.'
  if (/^cannot export table /.test(message)) return 'Remove the table from the export list and publish a view for readers.'
  const unpublished = message.match(/^publish view (\w+) in the module exports$/)
  if (unpublished) return 'Add '+unpublished[1]+' to the module export list.'
  if (/^specify a local table /.test(message)) return 'Add from followed by the name of a table owned by this module.'
  const table = message.match(/^unknown local table (\S+)$/)
  if (table) return 'Declare the local table '+table[1]+' here or use an existing table owned by this module.'
  if (/^expected a table failure /.test(message))
    return 'Import DatabaseErrors and list WriteConflict, UniqueViolation, DatabaseUnavailable or CommitUnknown.'
  if (/^expected table value type /.test(message)) return 'Use Int, Bool or Text as the table value type.'
  if (/^unknown table operation /.test(message)) return 'Use read, write or migrate on the owned table.'
  if (/module name must match/.test(message)) return 'Rename the file to match the module header, including letter case.'
  if (/^no crk\.json found/.test(message)) return 'Run cork card from a directory with crk.json or pass a source directory. See cork help card.'
  if (code === 'COMMAND_ERROR') return 'Check the reported project settings and arguments with cork help card.'
  return 'Correct the reported declaration and rerun cork check --suggest before requesting a card.'
}

export function explain(message,file,command,status,error,read,revision) {
  const location = message.match(/^(?:(.*?):)?(\d+):(\d+): (.*)$/s)
  const display = location?.[4] || message
  // Classify the original problem, even when the displayed hint mentions another one.
  const text = error?.diagnosticMessage ?? display
  const issue = {message:text,code:command === 'run' && status === 1 ? 'TYPED_FAILURE' : 'COMMAND_ERROR',file}
  if (location) Object.assign(issue,{code:'SOURCE_ERROR',file:location[1]?.trim() || file,line:+location[2],column:+location[3]})
  if (error?.file) issue.file = error.file
  if (error?.definition) issue.definition = error.definition
  const {names,argument,...details} = error?.details || {}
  Object.assign(issue,details)
  const mismatch = text.match(/^expected (.+), found (.+)$/)
  const missing = text.match(/^(\S+) omits (needs|fails) (\S+)/)
  if (mismatch && (details.code === 'TYPE_MISMATCH' || (!error || error.messageOnly) && command !== 'parse')) {
    Object.assign(issue,{code:'TYPE_MISMATCH',expected:mismatch[1],actual:mismatch[2],
      suggestion:'Supply '+mismatch[1]+' at this expression or change the enclosing signature if its contract is incorrect.'})
  }
  if (missing) {
    issue.code = 'MISSING_EFFECT'
    issue.definition ??= missing[1]
    issue.effect ??= missing[2]
    issue.actual ??= missing[3]
    issue.suggestion = 'Handle '+issue.actual+' or add it to '+issue.effect+' on '+issue.definition
  }
  if (!issue.suggestion && !details.code && command !== 'run') for (const [pattern,code,hint] of hints) {
    const m = text.match(pattern)
    if (m) {
      issue.code = code
      if (command !== 'card' || code !== 'PRIVATE_NAME') issue.suggestion = hint(m)
      break
    }
  }
  if (issue.code === 'ARGUMENT_LABEL') {
    issue.suggestion = issue.expected ? 'Use '+issue.expected+': for argument '+issue.position+' of '+issue.callee :
      'Pass argument '+issue.position+' of '+issue.callee+' without a label'
  }
  if (command === 'card') issue.suggestion ??= cardRepair(issue,error?.node)
  if (error?.diagnosticMessage !== undefined) issue.message = display
  if (!issue.file || !issue.line) return issue
  let source = error?.source
  if (source === undefined) {
    try { source = read?.(issue.file) } catch { return issue }
    if (source === undefined) return issue
  }
  if (revision) issue.revision = revision(source)
  const tokens = tokenize(source)
  const at = argument?.pos || error?.node || tokens.find(t=>t.line === issue.line && t.column === issue.column)
  if (!at) return issue
  const token = issue.code === 'UNKNOWN_FIELD' && at.text === '.' ?
    tokens.find(t=>t.start >= at.end && t.kind === 'token') || at : at
  issue.line = token.line
  issue.column = token.column
  issue.excerpt = source.split(/\r?\n/)[issue.line-1]
  if (token.start !== undefined) issue.span = {start:token.start,end:token.end}
  // Ranges are half-open UTF-8 bytes in exactly the revision above. Only an
  // explicit cork edit --write applies these. A signature change can alter the public contract.
  function edit(start,end,replacement) {
    if (!Number.isInteger(start) || !Number.isInteger(end)) return
    issue.edit = {start,end,text:replacement}
  }
  if (names) {
    const choices = alternatives(issue.actual,names)
    issue.candidates = choices.map(o=>o.name)
    if (choices.length) {
      issue.suggestion = 'Check the spelling. Nearby names include '+issue.candidates.join(', ')+'.'
      if (token.text === issue.actual && choices[0].rank !== choices[1]?.rank)
        edit(token.start,token.end,choices[0].name)
    }
  }
  if (issue.code === 'ARGUMENT_LABEL' && argument) {
    if (!issue.actual) edit(token.start,token.start,issue.expected+': ')
    else if (issue.expected) edit(token.start,token.end,issue.expected)
    else edit(token.start,argument.start.start,'')
  }
  if (missing && error?.signatureEnd) {
    const signature = tokens.filter(t=>t.kind === 'token' && t.start >= token.start && t.end <= error.signatureEnd)
    const fails = signature.findIndex(t=>t.text === 'fails')
    const last = issue.effect === 'needs' && fails >= 0 ? signature[fails-1] : signature.at(-1)
    const prefix = error.node[issue.effect].length ? ', ' : ' '+issue.effect+' '
    if (last) edit(last.end,last.end,prefix+issue.actual)
  }
  return issue
}
