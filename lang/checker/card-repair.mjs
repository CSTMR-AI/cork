// Only used when the shared diagnostic has no suggestion or checker repair.
// Use the public spelling from the diagnostic, not a linked identifier.
export function cardRepair(issue,error) {
  const {code,message,actual,definition,line,column} = issue
  if (code === 'UNKNOWN_NAME')
    return actual.includes('.') ? 'Check the qualifier and use a declared method or exported value in place of '+message.slice('unknown name '.length)+'.' :
      'Declare '+actual+' in scope or use a qualified name from an imported module.'
  if (code === 'UNKNOWN_FIELD') {
    const fields = error?.details?.names?.slice(0,5)
    return 'Replace '+actual+' with a declared field of this record.'+
      (fields?.length ? ' Available fields include '+fields.join(', ')+'.' : '')
  }
  const problem = code === 'COMMAND_ERROR' ? error?.message ?? message : message
  const repair = boundaryRepair(issue,error?.node) ?? sourceRepair(problem)
  if (repair) return repair
  if (code === 'COMMAND_ERROR') return projectRepair(problem,error)
  const where = definition || (error?.node?.kind || 'source')+' at '+line+':'+column
  return 'Isolate '+where+' in a copy of the module. Compare its inputs and result with the declared signature to locate the cause of “'+message+'”.'
}

function boundaryRepair({code,message,view,owner},node) {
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
  if (/^expected table value type /.test(message)) return 'Use Int, Bool or Text as the table value type.'
  if (/^unknown table operation /.test(message)) return 'Use read, write or migrate on the owned table.'
  if (/module name must match/.test(message)) return 'Rename the file to match the module header, including letter case.'
}

function sourceRepair(message) {
  const [first,kind,name] = message.split(' ',3)
  if (message.startsWith('duplicate or shadowing supply ')) return 'Supply each service only once, including bindings in enclosing with blocks.'
  if (first === 'duplicate') {
    if (kind === 'module') return 'Give each file a distinct module header matching its filename. Rename repeated nested modules and update their references.'
    if (kind === 'import') return 'Remove the repeated import of '+name+' and combine any required names in one list.'
    if (kind === 'table') return 'List '+name+' only once in the transaction declaration.'
    if (kind === 'host') return 'Use a distinct host group or function name for each foreign binding.'
    if (kind === 'implementation') return 'Remove the redundant implementation and use the existing instance for '+name+'.'
    return 'Remove or rename the duplicate '+message.slice('duplicate '.length)+' and update its references.'
  }
  if (first === 'unknown')
    return 'Use a declared '+kind+' in place of '+name+' or import the defining module and qualify the name.'
  if (first === 'shadowing') return 'Rename the new binding '+kind+' and its uses to a fresh local name.'
  if (message.startsWith('reserved or colliding project output ')) return 'Choose a unique file stem starting with a letter, using only letters, digits and underscores. Avoid crk_runtime and case-only differences. Match the module header.'
  if (first === 'reserved') {
    if (kind === 'module') return 'Rename the Prelude module and its references. Match the filename to the top-level module.'
    return 'Replace the reserved word '+name+' with a fresh identifier and update its uses.'
  }
  if (/^ambiguous qualifier /.test(message)) return 'Remove the listed module '+name+' from the import list and use its fully qualified path, or rename one conflicting module.'
  if (/^module and service collide /.test(message)) return 'Rename the service or module and update references so their qualifiers differ.'
  if (/^missing equation /.test(message)) return 'Add the missing equation for '+name+' with parameters matching its signature.'
  if (/^undeclared transaction /.test(message)) return 'Declare transaction '+name+' with its list of locally owned tables before using it.'
  if (/^no migrations declared /.test(message)) return 'Declare migrations on the owned table starting at version 1, or remove the migrate call.'
  if (/^(read|write|migrate) expects /.test(message)) return 'Pass '+name+' positional arguments to '+first+'.'
  if (/ outside declared transaction$/.test(message)) return 'Include the local table in the transaction declaration or move this access outside the transaction.'
  if (/ outside declared migration$/.test(message)) return 'Move this table access into a migration for '+first+'.'
  const atomic = message.match(/^(transaction|migration) requires direct table access|inside (transaction|migration)$/)
  if (atomic) return 'Move this operation outside the '+(atomic[1] || atomic[2])+' block. Keep only direct table access and pure helpers inside.'
  if (/^missing (test|contract) supply/.test(message)) {
    const service = message.split(' ')[3]
    return 'Add a with binding for '+(service || 'the contracted service')+' using a provider of that service.'
  }
  if (/^cyclic (contract )?supply/.test(message)) return 'Break the provider dependency cycle by choosing a provider that does not require a service in the cycle.'
  if (/^incorrect provider for |^invalid contract supply/.test(message)) return 'Bind each service once to a provider declared for that same service.'
  if (/^invalid provider /.test(message)) return 'Check that the provider names a declared service and give it a unique value name.'
  if (/^invalid dependency /.test(message)) return 'List only declared services in the provider’s needs clause and exclude the service it supplies.'
  if (/^no evidence for /.test(message)) {
    const goal = message.slice('no evidence for '.length)
    return /^[\w.]+\([a-z]\w*\)$/.test(goal) ?
      'Add given '+goal+' to the generic signature if callers must supply this constraint.' :
      'Check the available implementations for '+goal+' and the constraints on their type arguments. Use a supported type or implement the interface in an owning module.'
  }
  if (/^cyclic evidence /.test(message)) return 'Remove the circular given requirement and require evidence for a smaller type parameter.'
  if (/^missing parent /.test(message)) return 'Implement the parent interface '+name+' for the same type first.'
  if (/^invalid implementation head /.test(message)) return 'Match the outer type’s arity using distinct type variables. Leave the first slot open for a constructor interface.'
  if (/^inconsistent .*kind/.test(message)) return 'Use each type variable consistently as a type or as a constructor with one argument.'
  if (/ requires (Eq or Observe|Generate) for /.test(message)) return 'Provide the required implementation in the type’s defining module or change the law to use a supported type.'
  if (/^pattern .* cannot match /.test(message)) return 'Choose a constructor of the matched type and supply one pattern for each payload.'
  if (/^constant initialization cycle /.test(message)) return 'Break the cycle by removing the dependency on '+message.split(' ').at(-1)+' during constant initialization.'
  if (/^rename |^use |^parenthesize |^move |^choose /.test(message)) return message[0].toUpperCase()+message.slice(1)+'.'
  if (/^unexpected .* without opener/.test(message)) return 'Pair cleanup with an ensure body or remove the stray cleanup.'
  if (first === 'unexpected' && kind !== 'argument') return 'Move the misplaced declaration out of the block and keep only its permitted members.'
  if (first === 'expected' && kind === 'module') return 'Add a module '+name+' export (...) header to the imported file and list its public declarations.'
  if (message.startsWith('expected record,')) return 'Use a record value with the declared fields for this access or update.'
  if (message.startsWith('expected open constructor') || message.startsWith('expected a type with an open'))
    return 'Leave the first type parameter open. Use a unary constructor such as List or a partial application such as Result(_, Text).'
  if (first === 'expected' && message !== 'expected one project')
    return 'Supply '+message.slice('expected '.length).split(', found ')[0]+' at the highlighted position.'
}

function projectRepair(message,error) {
  if (/^no crk\.json found/.test(message)) return 'Run cork card from a directory with crk.json or pass a source directory.'
  if (/^no \.crk sources/.test(message)) return 'Add a .crk file to the source directory or point source in crk.json to the directory containing your files.'
  if (error?.path) return 'Check that '+error.path+' exists, is readable and matches the project and source paths.'
  if (message.includes('crk.json: ')) {
    const problem = message.split('crk.json: ').at(-1)
    if (problem === 'expected version 1') return 'Set "version" to 1 in crk.json.'
    if (problem.startsWith('unknown setting ')) return 'Remove the '+problem.slice('unknown setting '.length)+' setting from crk.json.'
    if (problem.startsWith('expected a nonempty path')) return 'Set '+problem.split(' ').at(-1)+' in crk.json to a nonempty path string.'
    if (problem.startsWith('paths must')) return 'Set paths in crk.json to an array of directory names.'
    if (problem.startsWith('main must')) return 'Set main in crk.json to a .crk file under source, or omit main.'
    return 'Fix the JSON syntax in crk.json at the reported position. Use a single object with double-quoted keys.'
  }
  if (message.startsWith('missing value for ')) return 'Supply a directory after '+message.slice('missing value for '.length)+'.'
  if (message.startsWith('unexpected argument ')) return 'Remove the unsupported argument '+message.slice('unexpected argument '.length)+'.'
  return 'Pass one project directory to cork card, or select a module with cork card MODULE --project DIR.'
}
