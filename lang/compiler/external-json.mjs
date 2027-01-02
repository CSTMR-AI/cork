// Derived Json.FromJson: read a Json.Value into a declared transparent type.
// `iface` is the linked name of the interface. The Json module's constructors
// are linked the same way, so its other names follow from it.
const jsonNumber = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/

function* fromJson(defs,env,iface,type,value) {
  const named = name=>iface.replace('FromJson',name)
  const is = (v,name)=>v.tag === named(name)
  const defsByName = defs.$types
  class Problem { constructor(problem) { this.problem = problem } }
  const steps = path=>path.map(step=>tag(named(typeof step === 'string' ? 'Key' : 'Index'),step))
  const missing = path=>{ throw new Problem(tag(named('Missing'),steps(path))) }
  const expected = (path,kind)=>{ throw new Problem(tag(named('Expected'),steps(path),kind)) }

  // The last binding of a repeated key wins, as in Json.field.
  const members = (v,path)=>{
    if (!is(v,'Object')) expected(path,'object')
    return new Map(array(v.args[0]).map(entry=>entry.pair))
  }
  const items = (v,path)=>{
    if (!is(v,'Array')) expected(path,'array')
    return array(v.args[0])
  }
  const number = (v,pattern,path,kind)=>
    is(v,'Number') && jsonNumber.test(v.args[0]) && pattern.test(v.args[0]) ? v.args[0] : expected(path,kind)

  function* walk(t,v,path,top) {
    if (path.length > 256) expected(path,'at most 256 nested containers')
    const custom = !top && (defs.$instances || defs)[iface+'/'+t.name+'/'+named('from_json')]
    if (custom) {
      const result = yield call(activate(custom,t),[v],env)
      if (result.tag === 'Ok') return result.args[0]
      const [problem] = result.args
      if (problem.tag === named('Invalid')) throw new Problem(problem)
      const [inner,...rest] = problem.args
      throw new Problem(tag(problem.tag,[...steps(path),...array(inner)],...rest))
    }
    switch (t.name) {
      case 'Int': return BigInt(number(v,/^-?\d+$/,path,'integer'))
      case 'Decimal': {
        const kind = 'plain decimal with at most six fractional digits'
        const parsed = parseDecimal(number(v,/^-?\d+(?:\.\d{1,6})?$/,path,kind))
        return parsed.args[0]
      }
      case 'Float': {
        const n = Number(number(v,jsonNumber,path,'finite float'))
        return Number.isFinite(n) ? n : expected(path,'finite float')
      }
      case 'Text': return is(v,'String') ? v.args[0] : expected(path,'string')
      case 'Bool': return is(v,'Boolean') ? v.args[0] : expected(path,'boolean')
      case 'Maybe': return is(v,'Null') ? none : some(yield* walk(t.args[0],v,path))
      case 'List': {
        const out = []
        for (const [i,item] of items(v,path).entries()) out.push(yield* walk(t.args[0],item,[...path,BigInt(i)]))
        return out
      }
      case 'Pair': return pair(...yield* several(t.args,v,path))
    }
    const d = defsByName.get(t.name)
    const params = new Map((d.vars || []).map((n,i) => [n,t.args[i]]))
    const of = part=>specializeType(part,params)
    if (d.fields) {
      const found = members(v,path), out = []
      for (const f of d.fields) {
        const fieldType = of(f.value), at = [...path,f.id]
        if (found.has(f.id)) out.push([f.id,yield* walk(fieldType,found.get(f.id),at)])
        else if (fieldType.name === 'Maybe') out.push([f.id,none])
        else missing(at)
      }
      return record(Object.fromEntries(out))
    }
    const short = c=>c.short || c.id
    const build = (c,args)=>tag(c.id,...args)
    const bare = d.constructors.every(c=>!c.args.length)
    const kind = 'one of '+d.constructors.map(short).join(', ')
    if (is(v,'String')) {
      const c = d.constructors.find(c=>short(c) === v.args[0] && !c.args.length)
      return c ? build(c,[]) : expected(path,kind)
    }
    if (bare || !is(v,'Object') || array(v.args[0]).length !== 1) expected(path,kind)
    const [name,payload] = array(v.args[0])[0].pair
    const c = d.constructors.find(c=>short(c) === name && c.args.length)
    if (!c) expected(path,kind)
    const at = [...path,name]
    return build(c,c.args.length === 1 ? [yield* walk(of(c.args[0]),payload,at)] :
      yield* several(c.args.map(of),payload,at))
  }
  function* several(types,v,path) {
    const found = items(v,path)
    if (found.length !== types.length) expected(path,types.length+' items')
    const out = []
    for (const [i,t] of types.entries()) out.push(yield* walk(t,found[i],[...path,BigInt(i)]))
    return out
  }

  try { return tag('Ok',yield* walk(type,value,[],true)) }
  catch (e) {
    if (e instanceof Problem) return tag('Err',e.problem)
    throw e
  }
}
