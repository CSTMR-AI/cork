// Included in the generated runtime only on explicit --batch builds.
// Resolve the field plan once per wrapper. Immutable scalars can use their
// native representation. Keep the general stack walker for composite data.
function batchCopy(type,defs,input,label) {
  function scalar(value,t,i,field='') {
    if (t.name==='Text' && typeof value==='string' && value.isWellFormed() ||
        t.name==='Bool' && typeof value==='boolean' ||
        t.name==='Int' && typeof value==='bigint') return value
    if (input && t.name==='Int' && Number.isSafeInteger(value)) return BigInt(value)
    return transfer(value,t,defs,input,false,label+'['+i+']'+field)
  }
  const fields=defs.get(type.name)?.fields
  if (type.args.length || !fields?.every(f=>['Int','Text','Bool'].includes(f.value.name)))
    return (v,i)=>scalar(v,type,i)

  // A null prototype makes assignment safe and prevents inherited runtime
  // markers. Records with marker fields still require explicit branding.
  const brand=fields.some(f=>['units','pair','tag'].includes(f.id))
  const plan=fields.map(f=>({...f,path:'.'+f.id}))
  return function flatRecord(v,i) {
    const row=input ? Object.create(null) : {}
    try {
      shape(v,plan.length)
      for (const {id,value,path} of plan) {
        const x=scalar(own(v,id),value,i,path)
        if (input) row[id]=x
        else Object.defineProperty(row,id,{value:x,enumerable:true,writable:true})
      }
    } catch (e) {
      if (!(e instanceof InvalidData)) throw e
      throw new TypeError(label+'['+i+']: '+e.message)
    }
    return input && brand ? record(row) : row
  }
}

function snapshotRows(values,copy) {
  if (!Array.isArray(values)) throw new TypeError('argument 1: expected array')
  const length=own(values,'length')
  shape(values,length,true)
  const inputs=new Array(length)
  for (let i=0;i<length;i++) inputs[i]=copy(own(values,i),i)
  return inputs
}

export function batchWrapper(fn,params,result,fails,defs,maxFrames) {
  const read=batchCopy(params[0],defs,true,'argument 1')
  const write=batchCopy(result,defs,false,'result')
  const errors={name:'Errors',args:fails.map(name=>({name,args:[]}))}
  return function batch(values,...shared) {
    if (arguments.length!==params.length) throw new TypeError('wrong number of arguments')
    const inputs=snapshotRows(values,read)
    const rest=shared.map((v,i)=>transfer(v,params[i+1],defs,true,false,'argument '+(i+2)))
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
  const read=batchCopy(type,defs,true,label)
  const write=batchCopy(type,defs,false,label)
  const fromMany=values=>snapshotRows(values,(value,i)=>write(read(value,i),i))
  tools.fromMany=fromMany
  const constructors=defs.get(type.name)?.constructors
  if (constructors?.length) {
    const names=constructors.map(c=>c.short || c.id)
    tools.matchMany=(values,cases)=>{
      const handlers=Object.create(null)
      for (const name of names) {
        const fn=cases && Object.getOwnPropertyDescriptor(cases,name)?.value
        if (typeof fn!=='function') throw new TypeError('expected a handler for '+name)
        handlers[name]=fn
      }
      return fromMany(values).map(row=>{
        const fn=handlers[row.tag]
        return fn(...row.args)
      })
    }
  }
  return [encode,decode,Object.freeze(tools)]
}
