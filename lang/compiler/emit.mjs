import { textValue } from '../checker/source.mjs'
import { checkPrelude } from '../checker/check.mjs'

const q = JSON.stringify
const local = name => 'v_' + name
const gen = (body, params = '') => '(function*(' + params + '){' + body + '})'
const scoped = body => '(yield* ' + gen(body) + '())'
const thunk = code => gen('return ' + code)
const primitiveLoops = new Set(['find','all','any','each','reverse','take','drop','at','last','flatten','zip','filter','reject','sort_by'])
const prelude = checkPrelude({tree:true}).tree

function literal(s) {
  if (s === '()') return 'null'
  if (s === 'true' || s === 'false') return s
  if (s.startsWith('"')) return q(textValue(s))
  if (s.endsWith('d')) {
    const [whole,frac = ''] = s.slice(0,-1).split('.')
    return '({units:' + BigInt(whole + frac.padEnd(6,'0')) + 'n})'
  }
  return s.includes('.') ? String(Number(s)) : BigInt(s) + 'n'
}

function patterns(row) {
  const names = []
  function pattern(p) {
    if (p.name === '_') return 'null'
    if (/^(true|false|\(\))$|^(-?\d|")/.test(p.name)) return '["=",'+literal(p.name)+']'
    if (/^[a-z]/.test(p.name)) return String(names.push(local(p.name))-1)
    const name = p.name === 'Pair' && p.text === '(' ? 'pair' : p.name
    const args = p.fields ? p.fields.map(f => f.value) : p.args
    return '['+q(name)+',['+args.map(pattern).join(',')+'],'+q(p.fields?.map(f => f.id) || [])+']'
  }
  const code = '[' + row.map(pattern).join(',') + ']'
  return { code, names:names.join(',') }
}

function group(eqs) {
  const groups = new Map()
  for (const eq of eqs) {
    if (!groups.has(eq.id)) groups.set(eq.id,[])
    groups.get(eq.id).push(eq)
  }
  return groups
}

export function emitDefinitions(items, library = false, verify = false, scope = items, mapping, direct, batch = !!direct) {
  const optimize = batch && !verify
  const shared = []
  const mark = node => mapping ? mapping.mark(node) : ''
  const global = library ? '$p' : '$g'
  const declarations = [...prelude,...scope].filter(d => d.kind === 'sig')
  const blocks = new Map(declarations.map(d => [d.id,(d.type.params || []).flatMap((p,i) => p.block ? [i] : [])]))
  const equations = group(scope.filter(d => d.kind === 'eq'))
  const constants = new Set([...equations].filter(([,eqs]) => !eqs[0].params).map(([id]) => id))
  const requirements = new Map(declarations.map(d => [d.id,d.requirements.map(r => r.type.name)]))
  const operations = new Set([...prelude,...scope].filter(d => d.kind === 'interface')
    .flatMap(d => d.methods.filter(m => m.kind === 'sig').map(m => m.id)))
  let serial = 0

  const concrete = type => !!type && /^[A-Z]/.test(type.name) && type.args?.every(concrete)
  function reference(x) {
    if (x.slot !== undefined) return local(x.id)
    if (x.proofs?.length) {
      const keys = x.proofs.map(p => p.key)
      const operation = operations.has(x.id) && !equations.has(x.id)
      const vars = operation ? [] : requirements.get(x.id)
      const select = 'R.select('+global+',$env,'+q(x.id)+','+q(keys)+','+q(vars || [])+','+operation+','+q(x.proofs.map(p=>p.type))+')'
      // A fully concrete constraint cannot depend on the caller's type
      // variables. Bind lazily after installation, once per site per program.
      if (!optimize || operation || !x.proofs.every(p=>concrete(p.type) && p.key.endsWith('/'+p.type.name)))
        return select
      const name = '$selected'+shared.length
      shared.push('let '+name+';')
      return '('+name+'??='+select+')'
    }
    if (x.id.startsWith('state.')) return '$cell['+q(x.id.slice(6))+']'
    if (x.id.includes('.') && !['Clock','Console'].includes(x.id.split('.')[0]))
      return '$env.providers.get('+q(x.id)+')'
    const name = global+'['+q(x.id)+']'
    return constants.has(x.id) ? '(yield* '+name+'($env))' : name
  }

  function cases(arms, args, tail) {
    return arms.map(({row,body,site}) => {
      const { code,names } = patterns(row)
      const action=optimize && body.kind==='body' ?
        '{'+mark(body)+steps(body.steps,tail)+'}' : 'return '+expr(body,tail)+';'
      return mark(site)+'{const $m=R.match('+code+','+args+');if($m){const ['+names+']=$m;'+action+'}}'
    }).join('\n') + '\nthrow new Error("unmatched input")'
  }

  function steps(xs, tail) {
    return xs.map((s,i) => {
      if (s.kind === 'bind') {
        const v = expr(s.value)
        if (!s.pat) return mark(s)+(s.id === '_' ? v+';' : 'const '+local(s.id)+'='+v+';')
        const { code,names } = patterns([s.pat])
        return mark(s)+'const ['+names+']=R.match('+code+',['+v+']);'
      }
      return i === xs.length-1 ? 'return '+expr(s,tail)+';' : expr(s)+';'
    }).join('\n')
  }

  function binary(x,a,b) {
    if (x.op === 'and' || x.op === 'or') return '('+a+(x.op === 'and' ? '&&' : '||')+b+')'
    if (verify && !x.proofs?.length && ['==','!='].includes(x.op))
      return '('+(x.op === '!=' ? '!' : '')+'$env.report.compare('+q(x.left.inferred)+','+a+','+b+'))'
    if (x.proofs?.length) {
      const op = ['==','!='].includes(x.op) ? 'equal' : x.op === '<>' ? 'concat' : 'lte'
      const key = x.proofs[0].key
      // The checker forbids replacing a built-in instance. Text concatenation
      // needs neither dictionary lookup nor an operator generator.
      if (optimize && key==='Semigroup/Text' && x.op==='<>') return '('+a+'+'+b+')'
      return '(yield* R.operator('+global+',$env,'+q(key)+','+q(op)+','+q(x.op)+','+a+','+b+'))'
    }
    return 'R.binary('+q(x.op)+','+a+','+b+')'
  }

  function expr(x,tail,assertion) {
    return mark(x)+expression(x,tail,assertion)
  }

  function expression(x, tail = false, assertion = false) {
    const e = v => expr(v)
    const protectedTail = tail ? 'keep' : false
    switch (x.kind) {
      case 'literal': return literal(x.type === 'Unit' ? '()' : x.text)
      case 'ref': return reference(x)
      case 'expect': {
        const mode = x.failure ? 'fails' : x.succeeds ? 'succeeds' : 'true'
        const pattern = x.failure ? patterns([x.failure]).code : 'null'
        const inequality = x.value.op === '!=' ? x.value.left.inferred : null
        return '(yield* R.claim($env,'+q(mode)+','+thunk(expr(x.value,false,mode==='true'))+','+pattern+','+q(inequality)+'))'
      }
      case 'call': {
        if (verify && x.callee.id === 'snapshot') {
          const id = x.args[0].id
          return id === 'Console' ? '$env.report.console.slice()' :
            '(yield* $env.providers.get('+q(id+'.#state')+').get())'
        }
        if (verify && x.callee.id === 'pending_children') return '$env.pending()'
        const positions = x.callee.kind === 'ref' && x.callee.slot === undefined ? blocks.get(x.callee.id) : []
        return '(yield R.call('+e(x.callee)+',['+x.args.map(e).join(',')+'],$env,'+q(tail)+','+q(positions || [])+'))'
      }
      case 'lambda': {
        const fn = gen('return '+expr(x.body,true),['$env',...x.params.map(n => n === '_' ? '$unused'+serial++ : local(n))].join(','))
        // A closed projection or arithmetic callback needs no per-row closure.
        // Never share callbacks that read a surrounding binding or dictionary.
        if (!optimize || !leaf(x.body,new Set(x.params))) return fn
        const name = '$callback'+shared.length
        shared.push('const '+name+'='+fn+';')
        return name
      }
      case 'unary': return x.op === 'not' ? '(!'+e(x.value)+')' : 'R.negate('+e(x.value)+')'
      case 'binary': {
        const a = e(x.left), b = e(x.right)
        // Capture only the two operands of a claim's outer comparison.
        // They can read services. Evaluate once in the original order and use
        // the exact same dictionary or test-only Observe instance as before.
        if (!assertion || !['==','!=','<','>','<=','>='].includes(x.op)) return binary(x,a,b)
        return scoped('const $left='+a+',$right='+b+',$ok='+binary(x,'$left','$right')+';'+
          'if (!$ok) $env.report.comparison={operator:'+q(x.op)+',left:$left,right:$right};return $ok;')
      }
      case 'pair': return 'R.pair('+x.items.map(e).join(',')+')'
      case 'list': {
        const items = '['+x.items.map(e).join(',')+']'
        return x.tail ? 'R.list('+items+','+e(x.tail)+')' : items
      }
      case 'record': return 'R.record({'+(x.base ? '...'+(constants.has(x.base) ? reference({id:x.base}) : local(x.base))+',' : '')+
        x.fields.map(f => '['+q(f.id)+']:'+e(f.value)).join(',')+'})'
      case 'select': return '('+e(x.value)+')['+q(x.field)+']'
      case 'body': return scoped(steps(x.steps,tail))
      case 'if': return '('+e(x.test)+'?'+expr(x.branches[0],tail)+':'+expr(x.branches[1],tail)+')'
      case 'match': {
        const name = '$subject'+serial++
        return scoped('const '+name+'=['+e(x.value)+'];'+cases(x.arms.map(a => ({row:[a.pat],body:a.value,site:a.pat})),name,tail))
      }
      case 'fail': return scoped('throw new R.Failure('+e(x.value)+')')
      case 'attempt': return '(yield* R.attempt('+thunk(expr(x.body,protectedTail))+'))'
      case 'retry': return '(yield* R.retry('+BigInt(x.count)+'n,'+(x.delay ? e(x.delay) : 'undefined')+','+thunk(expr(x.body,protectedTail))+'))'
      case 'ensure': {
        const resource = x.acquire ? local(x.acquire.id) : '$resource'
        const acquire = x.acquire ? thunk(e(x.acquire.value)) : 'null'
        const body = gen('return '+expr(x.main,protectedTail),resource)
        const cleanup = gen('return '+e(x.cleanup),resource+','+local(x.status))
        return '(yield* R.ensure('+[acquire,body,cleanup].join(',')+'))'
      }
      case 'parallel': case 'race':
        return '(yield R.fork('+q(x.kind)+',['+x.branches.map(b => gen('return '+expr(b,true),'$env')).join(',')+'],$env))'
      case 'timeout': return '(yield R.fork("timeout",['+gen('return '+expr(x.body,true),'$env')+'],$env,1,'+e(x.duration)+'))'
      case 'with': {
        const bindings = x.bindings.map(b => 'yield* $providers['+q(b.provider)+']($env);').join('\n')
        return '(yield* '+gen(bindings+'return '+expr(x.body,tail),'$env')+'({...$env,providers:new Map($env.providers)}))'
      }
      default: throw new SyntaxError('cannot generate ' + x.kind)
    }
  }
  // Only expressions that cannot emit a yield, inspect ambient state or
  // invoke a user implementation can skip the scheduler. Reuse expr for
  // the actual arithmetic and projection semantics.
  function leaf(x,locals) {
    if (x.proofs?.length) return false
    switch (x.kind) {
      case 'literal': return true
      case 'ref': return x.slot!==undefined && (!locals || locals.has(x.id))
      case 'select': case 'unary': return leaf(x.value,locals)
      case 'binary': return leaf(x.left,locals) && leaf(x.right,locals)
      case 'if': return leaf(x.test,locals) && x.branches.every(v=>leaf(v,locals))
      default: return false
    }
  }
  // Only fully checked, nonrecursive pipelines over built-in operations.
  // Count every call plus its callback as an upper bound on frame depth.
  // A small configured frame limit keeps the ordinary scheduled path.
  function pipeline(body,args) {
    let frames=1
    function builtinCall(x,id) {
      return x.kind==='call' && x.callee.kind==='ref' && x.callee.slot===undefined &&
        x.callee.ref==='Prelude.'+id && !equations.has(id)
    }
    // Inline only bounded, first-order local helpers. Keep user code and
    // arguments in separate lexical scopes and evaluate arguments once.
    const active=new Set()
    function helper(x) {
      const id=x.callee.id, eqs=equations.get(id)
      if (!eqs || active.has(id) || x.callee.proofs?.length || eqs.length>4 ||
          !eqs.every(eq=>items.includes(eq) && eq.params?.length===x.args.length)) return
      const values=x.args.map(lower)
      if (values.some(v=>!v)) return
      active.add(id)
      const arms=[]
      for (const eq of eqs) {
        const code=block(eq.body)
        if (!code) return
        const plain=p=>p.name==='_' || (p.binders?.length===1 && p.binders[0].id===p.name)
        if (eqs.length===1 && eq.params.every(plain)) {
          const names=eq.params.map((p,i)=>p.name==='_'?'$skip'+i:local(p.name))
          active.delete(id)
          return '(('+names.join(',')+')=>{{'+code+'}})('+values.join(',')+')'
        }
        // Only a simple optional-value split. Other pattern matrices stay
        // with the normal matcher and scheduler.
        const bindings=[], tests=[]
        for (const [i,p] of eq.params.entries()) {
          let name=p.name, value='$args['+i+']'
          if (name==='None' || name==='Some') {
            tests.push(value+'.tag==='+q(name))
            if (name==='None') {
              if (p.args.length) return
              continue
            }
            if (p.args.length!==1 || !plain(p.args[0])) return
            name=p.args[0].name
            value+='.args[0]'
          } else if (!plain(p)) return
          if (name!=='_') bindings.push('const '+local(name)+'='+value+';')
        }
        if (!tests.length) return
        arms.push('if('+tests.join('&&')+'){'+bindings.join('')+'{'+code+'}}')
      }
      active.delete(id)
      return '(($args)=>{'+arms.join('')+'throw new Error("unmatched input")})(['+values.join(',')+'])'
    }
    function lower(x) {
      if (frames>64) return
      if (leaf(x)) return expr(x)
      if (x.kind==='binary' && ['and','or'].includes(x.op)) {
        const a=lower(x.left), b=lower(x.right)
        return a && b && binary(x,a,b)
      }
      if (x.kind==='if') {
        const test=lower(x.test), yes=lower(x.branches[0]), no=lower(x.branches[1])
        return test && yes && no && '('+test+'?'+yes+':'+no+')'
      }
      if (x.kind==='binary' && x.proofs?.[0]?.key==='Ord/Int' && ['<','>','<=','>='].includes(x.op)) {
        const a=lower(x.left), b=lower(x.right)
        return a && b && '('+a+x.op+b+')'
      }
      if (x.kind==='record' && !x.base) {
        const fields=x.fields.map(f=>lower(f.value))
        if (fields.every(Boolean)) return 'R.record({'+x.fields.map((f,i)=>'['+q(f.id)+']:'+fields[i]).join(',')+'})'
        return
      }
      if (x.kind==='binary' && x.op==='<>' && x.proofs?.[0]?.key==='Semigroup/Text') {
        const a=lower(x.left), b=lower(x.right)
        return a && b && binary(x,a,b)
      }
      if (x.kind!=='call' || x.callee.kind!=='ref' || x.callee.slot!==undefined) return
      const id=x.callee.id
      frames++
      if (!builtinCall(x,id)) return helper(x)
      if (['text_length','text_slice','text_index'].includes(id)) {
        const values=x.args.map(lower)
        const fn={text_length:'batchLength',text_slice:'batchSlice',text_index:'batchIndex'}[id]
        return values.every(Boolean) && 'R.'+fn+'('+values.join(',')+')'
      }
      const [input,callback]=x.args
      // A literal fallback cannot change the evaluation order of user code.
      if (id==='default_to' && builtinCall(input,'parse_int') &&
          (callback.kind==='literal' || callback.kind==='unary' && callback.value.kind==='literal')) {
        frames++
        const text=lower(input.args[0]), fallback=lower(callback)
        return text && fallback && 'R.batchIntOr('+text+','+fallback+')'
      }
      if (id==='is_some' && builtinCall(input,'text_index')) {
        frames++
        // Only a lowercase ASCII literal can become a fixed /i pattern.
        // Never treat arbitrary text or user input as a regular expression.
        const [source,needle]=input.args
        if (builtinCall(source,'text_lower') && needle.kind==='literal' && /^"[a-z]{1,32}"$/.test(needle.text)) {
          frames++
          const body=lower(source.args[0])
          // In Unicode 17 only Kelvin sign and dotted capital I can
          // lowercase into ASCII letters. The latter also emits a combining
          // dot, so its i can match only the final letter of an ASCII word.
          const pattern=needle.text.slice(1,-1).replaceAll('k','[kK]').replace(/i$/,'[iİ]')
          return body && 'R.batchLowerContains('+body+','+needle.text+',/'+pattern+'/i)'
        }
        const [text,query]=input.args.map(lower)
        return text && query && '('+text+').includes('+query+')'
      }
      if (id==='text_lower' || id==='text_nfc') {
        const text=lower(input)
        return text && '('+text+')'+(id==='text_lower'?'.toLowerCase()':'.normalize("NFC")')
      }
      if (id==='map' && x.callee.proofs?.[0]?.key!=='Functor/List') return
      if (id==='sort_by' && x.callee.proofs?.[0]?.key!=='Ord/Int') return
      if (!['filter','sort_by','map'].includes(id) || callback?.kind!=='lambda' ||
          callback.params.length!==1 || callback.params[0]==='_') return
      frames++
      // A checked record projection is total and invokes no user code.
      // Keep arbitrary maps separate so later predicate failures stay first.
      const field=callback.body
      if (id==='map' && builtinCall(input,'filter') && field.kind==='select' &&
          field.value.kind==='ref' && field.value.slot!==undefined && field.value.id===callback.params[0]) {
        const [rows,test]=input.args
        if (test.kind==='lambda' && test.params.length===1 && test.params[0]!=='_') {
          frames+=2
          const list=lower(rows), predicate=lower(test.body)
          if (!list || !predicate) return
          return 'R.batchFilterField('+list+','+local(test.params[0])+'=>'+predicate+','+q(field.field)+')'
        }
      }
      const xs=lower(input), value=lower(callback.body)
      if (!xs || !value) return
      const fn=local(callback.params[0])+'=>'+value
      if (id==='map') {
        // A direct built-in Int sort creates a private, fresh result.
        // Consume it only after sorting completes. No captured value can
        // refer to this temporary and older runtimes ignore the extra flag.
        const consume=builtinCall(input,'sort_by') && input.callee.proofs?.[0]?.key==='Ord/Int'
        return 'R.batchMap('+xs+','+fn+(consume?',true':'')+')'
      }
      return id==='sort_by' ? 'R.batchRank('+xs+','+fn+')' : 'R.batchList('+xs+').'+id+'('+fn+')'
    }
    function block(body) {
      const parts=body.kind==='body' ? body.steps : [body]
      const lines=[]
      for (const [i,step] of parts.entries()) {
        if (i===parts.length-1) {
          const result=lower(step)
          if (!result) return
          lines.push('return '+result)
        } else {
          if (step.kind!=='bind' || step.pat || step.id==='_') return
          const value=lower(step.value)
          if (!value) return
          lines.push('const '+local(step.id)+'='+value+';')
        }
      }
      return lines.join('')
    }
    const code=block(body)
    const last=body.kind==='body' ? body.steps.at(-1) : body
    if (code && frames>1 && frames<=64)
      return {frames,code:'('+args+')=>{{'+code+'}}',owned:builtinCall(last,'map')}
  }
  function definition(eqs) {
    const hit = verify ? '$env.report?.coverage?.add('+q(eqs[0].id)+');' : ''
    return gen(hit+cases(eqs.map(eq => ({row:eq.params || [],body:eq.body,site:eq})),'$args',true),'$env,...$args')
  }
  const lines = []
  for (const d of items) {
    for (const c of d.kind === 'error' ? [d] : d.constructors || []) {
      if (c.short && c.short !== c.id) lines.push('R.tagNames.set('+q(c.id)+','+q(c.short)+');')
      const code = c.args.length ? gen('return R.tag('+q(c.id)+',...args)','_,...args') : 'R.tag('+q(c.id)+')'
      lines.push(mark(c)+global+'['+q(c.id)+']='+code+';')
    }
    if (d.kind === 'impl') for (const [name,eqs] of group(d.methods))
      lines.push(global+'['+q(d.id+'/'+d.target+'/'+name)+']='+definition(eqs)+';')
    if (d.kind === 'provider') {
      const body = ['const $cell=R.cell('+(d.state ? expr(d.state.value) : 'null')+');']
      if (verify) body.push('$env.providers.set('+q(d.service+'.#state')+',$cell);')
      for (const [name,eqs] of group(d.methods))
        body.push('$env.providers.set('+q(d.service+'.'+name)+',R.provided($env.providers,'+definition(eqs)+'));')
      lines.push(mark(d)+'$providers['+q(d.id)+']='+gen(body.join('\n'),'$env')+';')
    }
  }
  for (const [id,eqs] of group(items.filter(d => d.kind === 'eq'))) {
    if (library && primitiveLoops.has(id)) continue
    const name = mark(eqs[0])+global+'['+q(id)+']'
    const {params,body}=eqs[0]
    if (optimize && eqs.length===1 && params?.length &&
        params.every(p=>p.binders?.length===1 && p.binders[0].id===p.name)) {
      const args=params.map(p=>local(p.name)).join(',')
      if (direct) {
        const fast=leaf(body) ? {frames:1,code:'('+args+')=>'+expr(body)} : pipeline(body,args)
        if (fast) direct.set(id,fast)
      }
      // These parameters always match. Keep the scheduler frame and lexical
      // block, but avoid the argument matcher and a second do-block generator.
      const code=body.kind==='body' ? '{'+mark(body)+steps(body.steps,true)+'}' : 'return '+expr(body,true)
      lines.push(name+'='+gen(code,'$env,'+args)+';')
      continue
    }
    if (constants.has(id)) lines.push(name+'=R.constant('+gen('return '+expr(eqs[0].body),'$env')+');')
    else lines.push(name+'='+definition(eqs)+';')
  }
  if (verify) {
    const add = (d,bindings = [],target = '') => {
      const params = ['$env',...(d.params || []).map(p => local(p.id))].join(',')
      const before = bindings.map(b => 'yield* $providers['+q(b.provider)+']($env);').join('')
      const filter = d.filter ? 'if(!('+expr(d.filter)+'))return false;' : ''
      const body = before+filter+expr(d.body)+';return true;'
      lines.push('checks.push({target:'+q(target)+',fn:'+gen(body,params)+'});')
    }
    for (const d of items) {
      if (d.kind === 'test' || d.kind === 'law') add(d,d.bindings)
      if (d.kind === 'contract' || d.kind === 'impl') {
        const owner = scope.find(i => i.kind === (d.kind === 'impl' ? 'interface' : 'service') && i.id === d.id)
        for (const law of owner?.methods || []) if (law.kind === 'law') add(law,d.bindings,d.target || d.id)
      }
    }
  }
  return [...shared,...lines].join('\n')
}

export function librarySource(batch = false) {
  return 'export function library(R){const $p=R.'+(batch ? 'batchPrimitives' : 'primitives')+'();\n'+emitDefinitions(prelude,true,false,prelude,undefined,undefined,batch)+'\nconst $g=Object.create($p);$p.$instances=$g;return $g}\n'
}
