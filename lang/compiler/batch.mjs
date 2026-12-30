// Included in the generated runtime only on explicit --batch builds.
// Resolve the field plan once per wrapper. Immutable scalars can use their
// native representation. Keep the general stack walker for composite data.
// Node can identify proxies without invoking traps. Retain the single
// Reflect.ownKeys operation for proxies and hosts without this capability.
const batchProxy=globalThis.process?.getBuiltinModule?.('node:util')?.types?.isProxy
// Only for non-proxy flat records. Guard the read with an own-key and
// getter check. Setter-only and empty accessors read as undefined, so
// recheck those descriptors to retain the original rejection and path.
const batchGetter=typeof Object.prototype.__lookupGetter__==='function'
  ? Function.call.bind(Object.prototype.__lookupGetter__) : null
function flatShape(value,n) {
  if (!batchProxy || batchProxy(value)) return shape(value,n)
  if (!value || typeof value!=='object') invalid('object')
  const proto=Object.getPrototypeOf(value)
  if (proto!==null && proto!==Object.prototype) invalid('plain data')
  if (Object.getOwnPropertyNames(value).length!==n || Object.getOwnPropertySymbols(value).length)
    invalid('exact data shape')
  return batchGetter
}

function batchCopy(type,defs,input,label,flat,owned,parsed=false,hostRecord=false) {
  function scalar(value,t,i,field='',index) {
    if (t.name==='Text' && typeof value==='string' && value.isWellFormed() ||
        t.name==='Bool' && typeof value==='boolean' ||
        t.name==='Int' && typeof value==='bigint') return value
    if (input && t.name==='Int' && Number.isSafeInteger(value)) return BigInt(value)
    const location=index===undefined ? field : '['+index+']'+field
    return transfer(value,t,defs,input,false,label+'['+i+']'+location)
  }
  // Bound both depth and total expansion. Recursive, generic and unsupported
  // shapes fall back as a whole so the general walker owns cycle detection.
  let budget=128
  function plan(t,depth) {
    if (depth>12 || --budget<0) return null
    if (['Int','Text','Bool'].includes(t.name)) return {scalar:t}
    if (t.name==='List') {
      const item=plan(t.args[0],depth+1)
      return item && {item}
    }
    const fields=defs.get(t.name)?.fields
    if (t.args.length || !fields) return null
    const entries=[]
    for (const f of fields) {
      const child=plan(f.value,depth+1)
      if (!child) return null
      entries.push({id:f.id,path:'.'+f.id,child})
    }
    // A null prototype makes assignment safe. Marker fields still require
    // branding to distinguish a record from a tagged value or decimal.
    return {entries,brand:fields.some(f=>['units','pair','tag'].includes(f.id))}
  }
  const root=plan(type,0)
  if (!root || root.scalar) return (v,i)=>scalar(v,type,i)
  // Generated map loops create a fresh dense array. Immutable scalar elements
  // cannot alias a prepared input. Check each scalar without copying again.
  if (!input && owned && root.item?.scalar) return (xs,i)=>{
    for (let j=0;j<xs.length;j++) scalar(xs[j],root.item.scalar,i,'',j)
    return xs
  }
  // The host boundary still checks prototypes, all own keys and descriptors.
  // Build indexed diagnostic paths only on failure in these flat list loops.
  if (root.item?.entries?.every(f=>f.child.scalar) || root.item?.scalar) {
    const {entries,brand,scalar:item}=root.item
    // Only the private result of JSON.parse without a reviver qualifies.
    // These arrays are dense and their objects have only own data fields.
    // Validate keys and scalars before exposing a query, reusing parsed storage.
    if (parsed) return (xs,i)=>{
      let k
      try {
        if (!Array.isArray(xs)) invalid('List')
        for (let j=0;j<xs.length;j++) {
          const value=xs[j]
          if (item) { xs[j]=scalar(value,item,i,'',j); continue }
          k=j
          if (!value || typeof value!=='object' || Array.isArray(value)) invalid('plain data')
          if (Object.keys(value).length!==entries.length) invalid('exact data shape')
          for (const f of entries) {
            if (!Object.hasOwn(value,f.id)) invalid('own data property '+f.id)
            value[f.id]=scalar(value[f.id],f.child.scalar,i,f.path,j)
          }
          if (brand) record(value)
          k=undefined
        }
        return xs
      } catch (e) {
        if (!(e instanceof InvalidData)) throw e
        throw new TypeError(label+'['+i+']'+(k===undefined?'':'['+k+']')+': '+e.message)
      }
    }
    return (v,i)=>{
      let k
      try {
        const xs=input ? v : array(v)
        if (!Array.isArray(xs)) invalid('List')
        const n=own(xs,'length')
        shape(xs,n,true)
        // The array itself can be a proxy even if its elements are plain.
        // Never consult its get trap. For ordinary arrays reject holes and
        // accessors before reading, even if an inherited index exists.
        const dense=batchGetter && batchProxy && !batchProxy(xs)
        const out=new Array(n)
        for (let j=0;j<n;j++) {
          let value
          if (dense && Object.hasOwn(xs,j) && batchGetter(xs,j)===undefined) value=xs[j]
          if (value===undefined) value=own(xs,j)
          if (item) { out[j]=scalar(value,item,i,'',j); continue }
          k=j
          if (xs===value) throw new TypeError(label+'['+i+']['+j+']: expected acyclic data')
          const get=flatShape(value,entries.length)
          if (input && flat) {
            const row=flat(value,own,scalar,entries,i,j,get)
            out[j]=brand ? record(row) : row
            k=undefined
            continue
          }
          const row=input ? Object.create(null) : {}
          for (const f of entries) {
            const x=scalar(own(value,f.id),f.child.scalar,i,f.path,j)
            if (input) row[f.id]=x
            else Object.defineProperty(row,f.id,{value:x,enumerable:true,writable:true})
          }
          out[j]=input && brand ? record(row) : row
          k=undefined
        }
        return out
      } catch (e) {
        if (!(e instanceof InvalidData)) throw e
        throw new TypeError(label+'['+i+']'+(k===undefined?'':'['+k+']')+': '+e.message)
      }
    }
  }
  const nested=root.item || root.entries.some(f=>!f.child.scalar)
  function visit(node,v,i,path,ancestors) {
    if (ancestors) {
      if (ancestors.includes(v)) throw new TypeError(label+'['+i+']'+path+': expected acyclic data')
      ancestors.push(v)
    }
    try {
      if (node.item) {
        const xs=input ? v : array(v)
        if (!Array.isArray(xs)) invalid('List')
        const length=own(xs,'length')
        shape(xs,length,true)
        const result=new Array(length)
        for (let k=0;k<length;k++) {
          const value=own(xs,k), field=path+'['+k+']'
          result[k]=node.item.scalar ? scalar(value,node.item.scalar,i,field) : visit(node.item,value,i,field,ancestors)
        }
        return result
      }
      // Only flat scalar host copies can use the guarded own-data fast path.
      // A proxy still receives one ownKeys trap and a descriptor per field.
      const get=hostRecord ? flatShape(v,node.entries.length) : shape(v,node.entries.length)
      const internal=input && !hostRecord
      const row=internal ? Object.create(null) : {}
      for (const field of node.entries) {
        const {id,child}=field, key=path+field.path
        let value
        if (get && Object.hasOwn(v,id) && get(v,id)===undefined) value=v[id]
        if (value===undefined) value=own(v,id)
        const x=child.scalar ? scalar(value,child.scalar,i,key) : visit(child,value,i,key,ancestors)
        if (internal) row[id]=x
        else Object.defineProperty(row,id,{value:x,enumerable:true,writable:true})
      }
      return internal && node.brand ? record(row) : row
    } catch (e) {
      if (!(e instanceof InvalidData)) throw e
      throw new TypeError(label+'['+i+']'+path+': '+e.message)
    } finally { ancestors?.pop() }
  }
  return (v,i)=>visit(root,v,i,'',nested ? [] : null)
}

function snapshotRows(values,copy) {
  if (!Array.isArray(values)) throw new TypeError('argument 1: expected array')
  const length=own(values,'length')
  shape(values,length,true)
  const inputs=new Array(length)
  // A prior element can mutate later slots. Recheck ownership and the
  // absence of getters at the point of use, even on a dense array.
  const dense=batchGetter && batchProxy && !batchProxy(values)
  for (let i=0;i<length;i++) {
    let v
    if (dense && Object.hasOwn(values,i) && batchGetter(values,i)===undefined) v=values[i]
    inputs[i]=copy(v===undefined ? own(values,i) : v,i)
  }
  return inputs
}

// Never expose raw snapshots. The registry identity also distinguishes two
// modules with equally named, independently declared types.
const batchSnapshots=new WeakMap()
// Worker-only accumulator. Neither tentative rows nor their mutable backing
// array escape. Sealing transfers ownership to a normal prepared closure.
const pageFactories=new WeakMap()
export function batchPageCollector(fn) {
  const create=pageFactories.get(fn)
  if (!create) throw new TypeError('expected a List-first batch export')
  return create()
}

// Advisory only. Accept workload properties, never the rows themselves.
function batchGuide(name,list,options={}) {
  const keys=['repeated','responsive','node','json','bounded','independent']
  if (!options || typeof options!=='object' || Array.isArray(options))
    throw new TypeError('expected workload flags')
  const flags=Object.create(null)
  for (const k of Reflect.ownKeys(options)) {
    if (!keys.includes(k)) throw new TypeError('expected workload flags: '+keys.join(', '))
    const v=own(options,k)
    if (typeof v!=='boolean') throw new TypeError('expected boolean '+k)
    flags[k]=v
  }
  const {repeated,responsive,node,json,bounded,independent}=flags
  const key=JSON.stringify(name)
  const result=(mode,reason,example)=>({mode,reason,example})
  const blocked=reason=>result('blocked',reason,null)
  if (bounded || responsive) {
    if (!list) return blocked('Expose a synchronous function taking a List first.')
    if (bounded && !independent)
      return blocked('Confirm independent pages first. Global sorting or aggregation needs a merge strategy.')
    if (!node || !json)
      return blocked('The worker needs Node and JSON-compatible inputs. Keep exact large integers on the synchronous path.')
    if (bounded) return result('partitioned','Use lazy bounded pages. Earlier results can arrive before a later failure.',
      'for await (const part of worker.chunks('+key+', pages, argsJson)) await consume(part)')
    return result('worker','Reuse the worker and release the snapshot. Include startup and transfer in measurements.',
      'const query = await worker.prepare('+key+', rowsJson)\ntry { await consume(await query.run(argsJson)) } finally { await query.release() }')
  }
  if (list && (repeated || json)) return result('prepared','Retain one snapshot. Prepare again when the data changes.',
    'const query = app.$batch['+key+'].'+(json?'prepareJSON(rowsJson)':'prepare(rows)')+'\nquery(...args)')
  return result('ordinary','Start with the ordinary export for a single call. Measure before adding isolation.',
    'app['+key+'](input, ...args)')
}

export function batchWrapper(fn,params,result,fails,defs,maxFrames,direct,flat,owned,name) {
  const read=batchCopy(params[0],defs,true,'argument 1',flat)
  const write=batchCopy(result,defs,false,'result',null,owned)
  const errors={name:'Errors',args:fails.map(name=>({name,args:[]}))}
  function batch(values,...shared) {
    if (arguments.length!==params.length) throw new TypeError('wrong number of arguments')
    return execute(snapshotRows(values,read),shared)
  }
  batch.guide=options=>batchGuide(name,params[0].name==='List',options)
  if (params[0].name==='List') {
    const type=JSON.stringify(params[0])
    function bind(inputs) {
      const query=(...shared)=>{
        if (shared.length!==params.length-1) throw new TypeError('wrong number of arguments')
        return execute(inputs,shared)[0]
      }
      batchSnapshots.set(query,{defs,type,inputs})
      return query
    }
    batch.prepare=function prepare(rows) {
      if (arguments.length!==1) throw new TypeError('wrong number of arguments')
      return bind([read(rows,0)])
    }
    let readJSON
    function parseRows(text) {
      if (arguments.length!==1 || typeof text!=='string') throw new TypeError('expected JSON text: use prepare(rows) for JavaScript objects')
      let rows
      try { rows=JSON.parse(text) } catch { throw new SyntaxError('invalid JSON') }
      readJSON??=batchCopy(params[0],defs,true,'argument 1',flat,false,true)
      return readJSON(rows,0)
    }
    batch.prepareJSON=function prepareJSON(text) {
      if (arguments.length!==1) throw new TypeError('expected JSON text')
      return bind([parseRows(text)])
    }
    pageFactories.set(batch,()=>{
      let rows=[]
      return {
        appendRows(lines) {
          if (!rows) throw new Error('closed ingestion')
          try {
            readJSON??=batchCopy(params[0],defs,true,'argument 1',flat,false,true)
            // The one-element input array never escapes into a snapshot.
            // Reuse it without reordering per-record parse and shape errors.
            const one=[null]
            for (const line of lines) {
              // Keep parser excerpts private, and never accept two values
              // smuggled into one record by joining JSON fragments.
              try { one[0]=JSON.parse(line) }
              catch { throw new TypeError('invalid JSON at row '+rows.length) }
              try { rows.push(readJSON(one,0)[0]) }
              catch (e) { throw new TypeError('row '+rows.length+': '+e.message) }
            }
          } catch (e) { rows=null; throw e }
        },
        append(text) {
          if (!rows) throw new Error('closed ingestion')
          try {
            const page=parseRows(text)
            for (let i=0;i<page.length;i++) rows.push(page[i])
          } catch (e) { rows=null; throw e }
        },
        finish() {
          if (!rows) throw new Error('closed ingestion')
          const snapshot=bind([rows])
          rows=null
          return snapshot
        }
      }
    })
    batch.reuse=function reuse(query) {
      const source=batchSnapshots.get(query)
      if (!source || source.defs!==defs || source.type!==type) throw new TypeError('incompatible snapshot: prepare a List of the same type from this module')
      return bind(source.inputs)
    }
  }
  return batch

  function execute(inputs,shared) {
    const rest=shared.map((v,i)=>transfer(v,params[i+1],defs,true,false,'argument '+(i+2)))
    if (direct) {
      const out=new Array(inputs.length)
      for (let i=0;i<inputs.length;i++) out[i]=write(direct(inputs[i],...rest),i)
      return out
    }
    return run(function* (env) {
      const out=new Array(inputs.length)
      for (let i=0;i<inputs.length;i++) {
        try {
          // The scheduler's protected tail call retains this continuation
          // without consuming a frame from the user's recursion budget.
          const value=yield call(fn,[inputs[i],...rest],env,'keep')
          const copied=write(value,i)
          out[i]=fails.length ? tag('Ok',copied) : copied
        } catch (e) {
          if (!fails.length || !(e instanceof Failure)) throw e
          out[i]=tag('Err',transfer(e.value,errors,defs,false))
        }
      }
      return out
    },[],{maxFrames})
  }
}

// Retain the scalar codec API. Snapshot every row and every handler before
// dispatch so a bad final row cannot leave earlier host work half executed.
export function batchCodecs(type,declarations,label) {
  const [encode,decode,scalar]=codecs(type,declarations,label)
  const tools=Object.assign(Object.create(null),scalar)
  const defs=new Map(declarations.map(d=>[d.id,d]))
  // Flat scalar records have no mutable children or tag conversions.
  // Build final host descriptors during validation, preserving field
  // order, including for __proto__ and runtime marker names.
  const fields=defs.get(type.name)?.fields
  const flatRecord=fields?.length<=32 && fields.every(f=>['Int','Text','Bool'].includes(f.value.name))
  const read=batchCopy(type,defs,true,label,null,false,false,flatRecord)
  const write=batchCopy(type,defs,false,label)
  const constructors=defs.get(type.name)?.constructors
  // Input transfer already produced a fresh, canonical host-shaped value
  // when no tag needs shortening and every payload is an immutable scalar.
  const canonical=constructors?.length && constructors.every(c=>(!c.short || c.id===c.short) &&
    c.args.every(t=>['Int','Text','Bool'].includes(t.name)))
  const convert=canonical || flatRecord ? read : (value,i)=>write(read(value,i),i)
  const fromMany=values=>snapshotRows(values,convert)
  tools.fromMany=fromMany
  if (constructors?.length) {
    const names=constructors.map(c=>c.short || c.id)
    function snapshotHandlers(cases) {
      const handlers=Object.create(null)
      for (const name of names) {
        const fn=cases && Object.getOwnPropertyDescriptor(cases,name)?.value
        if (typeof fn!=='function') throw new TypeError('expected a handler for '+name)
        handlers[name]=fn
      }
      return handlers
    }
    tools.matchMany=(values,cases)=>{
      const handlers=snapshotHandlers(cases)
      return fromMany(values).map(row=>{
        const fn=handlers[row.tag]
        return fn(...row.args)
      })
    }
    tools.matchManyAsync=async (values,cases,signal=new AbortController().signal)=>{
      signal.throwIfAborted()
      const handlers=snapshotHandlers(cases)
      const rows=fromMany(values)
      const out=[]
      for (const row of rows) {
        signal.throwIfAborted()
        const fn=handlers[row.tag]
        out.push(await fn(...row.args,signal))
      }
      signal.throwIfAborted()
      return out
    }
  }
  return [encode,decode,Object.freeze(tools)]
}

// Resolve the built-in order once per sort. Preserve dictionary dispatch for
// other keys and evaluate each key exactly once in input order before sorting.
export function batchPrimitives() {
  const p=primitives(), sort=p.sort_by
  p.sort_by=function* (env,xs,key) {
    if (env.dictionary?.k!=='Int' || p.$instances?.['Ord/Int/lte'])
      return yield* sort(env,xs,key)
    const rows=[]
    for (const x of array(xs)) rows.push({x,key:yield call(key,[x],env)})
    rows.sort((a,b)=>a.key<b.key ? -1 : a.key>b.key ? 1 : 0)
    for (let i=0;i<rows.length;i++) rows[i]=rows[i].x
    return rows
  }
  p.text_length=builtin(batchLength)
  p.text_index=builtin(batchIndex)
  p.text_slice=builtin(batchSlice)
  return p
}

export function batchFilterField(xs,test,field) {
  const values=array(xs), out=[]
  for (const row of values) if (test(row)) out.push(row[field])
  return out
}

export function batchMap(xs,fn,consume=false) {
  const values=array(xs), out=consume ? values : new Array(values.length)
  for (let i=0;i<values.length;i++) out[i]=fn(values[i])
  return out
}

// Well-formed Text has exactly one high surrogate per supplementary scalar.
// Count offsets without allocating an array of individual characters.
function scalarCount(s,end=s.length) {
  let count=end
  for (let i=0;i<end;i++) {
    const c=s.charCodeAt(i)
    if (c>=0xd800 && c<=0xdbff) { count--; i++ }
  }
  return count
}
export function batchLength(s) { return BigInt(scalarCount(s)) }
// The emitter specialises ASCII literal membership for Unicode 17.
// Other Unicode versions still use native whole-string casing on non-ASCII.
const batchUnicode17=globalThis.process?.versions?.unicode==='17.0'
export function batchLowerContains(text,needle,pattern) {
  if (text.length<1024 || !batchUnicode17 && /[^\x00-\x7f]/.test(text))
    return text.toLowerCase().includes(needle)
  return pattern.test(text)
}
export function batchIndex(s,needle) {
  const i=s.indexOf(needle)
  return i<0 ? none : some(BigInt(scalarCount(s,i)))
}
export function batchSlice(s,start,end) {
  const a=Number(start), b=Number(end)
  if (!/[\uD800-\uDBFF]/.test(s)) return s.slice(a,b)
  const size=a<0 || b<0 ? scalarCount(s) : 0
  const from=a<0 ? Math.max(0,size+a) : a
  const to=b<0 ? Math.max(0,size+b) : b
  if (to<=from) return ''
  let i=0, left=0
  for (let n=0;n<to && i<s.length;n++) {
    i+=s.codePointAt(i)>65535 ? 2 : 1
    if (n<from) left=i
  }
  return s.slice(left,i)
}

// Inputs here have already crossed the checked boundary. Keep sorting stable,
// independent of the snapshot and evaluate the key once per row.
export function batchList(xs) { return array(xs) }
export function batchRank(xs,key) {
  const input=array(xs)
  const compare=(a,b)=>a<b ? -1 : a>b ? 1 : 0
  // Group repeated Int keys in encounter order. Cap the number of buckets
  // and reuse every computed key when reverting to a comparison sort.
  const groups=new Map()
  const limit=Math.max(256,Math.min(4096,input.length>>>5))
  let i=0
  while (i<input.length && groups.size<limit) {
    const x=input[i++], k=key(x), bucket=groups.get(k)
    if (bucket) bucket.push(i-1)
    else groups.set(k,[i-1])
  }
  if (i===input.length) {
    const out=new Array(i)
    let j=0
    for (const k of [...groups.keys()].sort(compare))
      for (const index of groups.get(k)) out[j++]=input[index]
    return out
  }
  // For many distinct ranks, convert each exact safe key once instead of
  // comparing BigInts at every sort step. Wide keys stay BigInts. Relational
  // comparisons between BigInts and integral Numbers preserve exact order.
  // Keep the original indices, including for previously grouped keys.
  // Stable sorting then preserves encounters even across the cutoff.
  const keys=new Array(input.length), order=new Uint32Array(input.length)
  function save(index,k) {
    const n=Number(k)
    keys[index]=Number.isSafeInteger(n)?n:k
    order[index]=index
  }
  for (const [k,bucket] of groups) for (const index of bucket) save(index,k)
  for (;i<input.length;i++) save(i,key(input[i]))
  order.sort((a,b)=>compare(keys[a],keys[b]))
  const rows=new Array(input.length)
  for (let j=0;j<rows.length;j++) rows[j]=input[order[j]]
  return rows
}

// Same accepted decimal integer syntax as parse_int. Avoid an intermediate
// Maybe only when the caller immediately consumes it with a literal fallback.
export function batchIntOr(text,fallback) {
  return /^-?\d+$/.test(text) ? BigInt(text) : fallback
}
