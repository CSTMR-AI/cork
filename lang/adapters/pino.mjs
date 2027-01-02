// A Log sink for pino. The application installs pino and passes its logger, so
// levels, redaction, destinations and flushing stay under its control.
const methods = {debug:'debug',info:'info',warning:'warn',error:'error'}

export function pino_sink(logger) {
  if (Object.values(methods).some(name => typeof logger?.[name] !== 'function'))
    throw new TypeError('expected a pino logger')
  return ({level,module,message,fields}) => {
    // A repeated name keeps all its values, as a list in the order written.
    const named = new Map()
    for (const {name,value} of fields) {
      if (!named.has(name)) named.set(name,[])
      named.get(name).push(typeof value === 'bigint' ? String(value) : value)
    }
    // Fields are nested so that a name cannot replace one that pino writes.
    logger[methods[level]]({module,fields:Object.fromEntries([...named].map(([name,values]) =>
      [name,values.length > 1 ? values : values[0]]))},message)
  }
}
