// Included in the generated runtime only on explicit --batch builds.
export function batchWrapper(fn,params,result,fails,defs,maxFrames) {
  // Immutable scalars already in the canonical representation need no copy.
  // Route all conversions, invalid inputs and composite data through transfer.
  function copy(v,t,input,i) {
    if (t.name==='Text' && typeof v==='string' && v.isWellFormed() ||
        t.name==='Bool' && typeof v==='boolean' ||
        t.name==='Int' && typeof v==='bigint') return v
    return transfer(v,t,defs,input,false,(input?'argument 1':'result')+'['+i+']')
  }
  const errors={name:'Errors',args:fails.map(name=>({name,args:[]}))}
  return function batch(values,...shared) {
    if (arguments.length!==params.length) throw new TypeError('wrong number of arguments')
    if (!Array.isArray(values)) throw new TypeError('argument 1: expected array')
    const length=own(values,'length')
    shape(values,length,true)
    const inputs=new Array(length)
    for (let i=0;i<length;i++) inputs[i]=copy(own(values,i),params[0],true,i)
    const rest=shared.map((v,i)=>transfer(v,params[i+1],defs,true,false,'argument '+(i+2)))
    return run(function* (env) {
      const out=new Array(inputs.length)
      for (let i=0;i<inputs.length;i++) {
        try {
          // The scheduler's protected tail call retains this continuation
          // without consuming a frame from the user's recursion budget.
          const value=yield call(fn,[inputs[i],...rest],env,'keep')
          const copied=copy(value,result,false,i)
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
