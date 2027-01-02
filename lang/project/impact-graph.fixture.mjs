// A checked project on disk and the graph built from it, for the graph tests.
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { project, plan } from './project.mjs'
import { impactGraph, affected } from './impact-graph.mjs'

export function load(t,files) {
  const root = mkdtempSync(join(tmpdir(),'cork-graph-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  mkdirSync(join(root,'src'))
  writeFileSync(join(root,'crk.json'),'{"version":1,"source":"src"}')
  for (const [name,text] of Object.entries(files)) writeFileSync(join(root,'src',name),text)
  const graph = impactGraph(plan(project(root),{decisions:true}).checked)
  // Everything one declaration reaches, by the name it is reported under.
  const reach = name=>{
    if (!graph.nodes.has(name)) throw new Error('no declaration '+name)
    return affected(graph,[name])
  }
  return {graph,reach}
}
