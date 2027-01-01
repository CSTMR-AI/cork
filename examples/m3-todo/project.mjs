import { readFileSync, readdirSync } from 'node:fs'

function read(path) {
  return readFileSync(new URL(path, import.meta.url), 'utf8')
}

// Only source inputs travel to the disposable test and conformance projects.
export function projectFiles(fault) {
  const files = { 'crk.json': read('cork/crk.json') }
  for (const name of readdirSync(new URL('cork/src/', import.meta.url))) {
    if (name.endsWith('.crk')) files['src/' + name] = read('cork/src/' + name)
  }
  if (fault) {
    const { file, match, replace } = JSON.parse(read('faults/' + fault + '.json'))
    if (files[file].split(match).length !== 2) throw Error('Stale fault: ' + fault)
    files[file] = files[file].replace(match, replace)
  }
  return files
}
