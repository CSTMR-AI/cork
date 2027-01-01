import { lstatSync,readFileSync,readdirSync,realpathSync } from 'node:fs'
import { resolve,sep } from 'node:path'
import { recordName } from '../../lang/feedback/compatibility.mjs'

export const records='scripts/stability/changes/'
export const baseline='scripts/stability/baselines/'
export const decisions='scripts/stability/decisions/'

export function recordPath(root,name,directory=false) {
  const base=realpathSync(root)
  const path=resolve(base,name)
  const stat=lstatSync(path,{throwIfNoEntry:false})
  if (!path.startsWith(base+sep) || !(directory ? stat?.isDirectory() : stat?.isFile() && stat.nlink===1) ||
      realpathSync(path)!==path)
    throw Error('Missing or linked compatibility record '+name)
  return path
}

function checkFile(dir,name) {
  const pattern=dir===baseline ? /^[a-f0-9]{7,40}\.json$/ : recordName
  if (!pattern.test(name)) throw Error('Noncanonical compatibility record '+dir+name)
}

export function recordFiles(root,dir) {
  const names=readdirSync(recordPath(root,dir,true))
  for (const name of names) {
    checkFile(dir,name)
    recordPath(root,dir+name)
  }
  return names.sort()
}

export const decode=bytes=>new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)

export function parseJSON(source,assessments=false) {
  // JSON.parse validates syntax but visits only the last occurrence of a key.
  // Count every key token in the validated source, skipping whole string values
  // (including escaped quotes). Even escaped aliases must survive one for one.
  let keys=0
  const value=JSON.parse(source,(key,value,context)=>{
    if (value && typeof value==='object' && !Array.isArray(value)) keys+=Object.keys(value).length
    if (assessments && typeof value==='number' && !/^[1-9][0-9]*$/.test(context.source))
      throw Error('Expected canonical positive integer section')
    return value
  })
  for (const match of source.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?/g)) if (match[1]) keys--
  if (keys!==0) throw Error('Duplicate JSON key in compatibility input')
  return value
}

export function readRecord(root,dir,file) {
  return parseJSON(decode(readFileSync(recordPath(root,dir+file))),dir===records || dir===decisions)
}

// Git paths are case sensitive even when the checkout is not. Reserve the
// policy namespaces before applying prefix filters to a diff or directory.
const reserved=new Map([
  ['', ['scripts','lang','docs','site','package.json','AGENTS.md']],
  ['lang',['DECISIONS.md']],
  ['scripts',['stability']],
  ['scripts/stability',['approvers.json','history.json','legacy-manifest.json','Adapter.crk','probes.mjs','changes','decisions','baselines']]
])
function checkName(parent,name) {
  const folded=name.normalize('NFKC').replace(/[\s\p{C}]/gu,'').replace(/^\.+|\.+$/g,'').toLowerCase()
  if (reserved.get(parent).some(key=>key.toLowerCase()===folded && key!==name) ||
      parent==='scripts/stability' && !/^[a-zA-Z0-9._-]+$/.test(name))
    throw Error('Noncanonical compatibility record path '+name)
}

export function checkPath(path) {
  for (const dir of [records,decisions,baseline]) {
    if (path.startsWith(dir)) return checkFile(dir,path.slice(dir.length))
  }
  let parent=''
  for (const name of path.split('/')) {
    if (!reserved.has(parent)) break
    checkName(parent,name)
    parent=parent ? parent+'/'+name : name
  }
}

export function checkDirectories(root) {
  for (const parent of reserved.keys()) {
    const dir=parent ? recordPath(root,parent,true) : root
    for (const name of readdirSync(dir)) {
      checkName(parent,name)
      if (parent==='scripts/stability' && (name==='probes.mjs' || name==='Adapter.crk'))
        recordPath(root,parent+'/'+name)
    }
  }
}
