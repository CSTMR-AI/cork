export type Title = string & { readonly __title: unique symbol }

export function normalize(raw: unknown): Title {
  if (typeof raw !== 'string') throw Error('Expected a string')
  const title = raw.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '')
  if (!title || [...title].length > 80) throw Error('Invalid title')
  return title as Title
}
