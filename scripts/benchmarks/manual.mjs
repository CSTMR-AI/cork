// Reference using only the ordinary generated scalar API.
function convert(rows, type) {
  if (!Array.isArray(rows) || Object.getPrototypeOf(rows) !== Array.prototype ||
      Reflect.ownKeys(rows).length !== rows.length + 1) throw new TypeError('expected dense array')
  const result = []
  for (let i = 0; i < rows.length; i++) {
    const property = Object.getOwnPropertyDescriptor(rows, i)
    if (!property || !('value' in property)) throw new TypeError('expected data property')
    result.push(type.from(property.value))
  }
  return result
}

export function adapt({ Item, Action }, rows, actions, cases) {
  const items = convert(rows, Item)
  const handlers = Object.create(null)
  for (const name of ['Add', 'Remove', 'Reset']) {
    const fn = cases && Object.getOwnPropertyDescriptor(cases, name)?.value
    if (typeof fn !== 'function') throw new TypeError('missing handler')
    handlers[name] = fn
  }
  const results = convert(actions, Action).map(action => {
    const fn = handlers[action.tag]
    return fn(...action.args)
  })
  return { items, results }
}
