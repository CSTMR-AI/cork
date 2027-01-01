// Run from a checkout with the pinned dev dependencies. Never write into the source tree.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { availableParallelism, cpus, platform, release, tmpdir, totalmem } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'
import { buildSync, version } from 'esbuild'

const check = process.argv[2] === '--check'
if (process.argv.length !== (check ? 3 : 2)) throw new Error('usage: node lang/benchmarks/run.mjs [--check]')
const here = import.meta.dirname
const cork = fileURLToPath(new URL('../cork',import.meta.url))
const tsc = import.meta.resolve('typescript/bin/tsc')
const names = ['Cork','TypeScript']
const dir = mkdtempSync(join(tmpdir(),'cork-benchmark-'))
const node = (...args)=>execFileSync(process.execPath,args,{cwd:dir,encoding:'utf8'})
const order = i=>i%2 ? names.toReversed() : names
const samples = {Cork:{compile:[],positive:[],ordered:[]},TypeScript:{compile:[],positive:[],ordered:[]}}

function compile(name,i) {
  const out = join(dir,name+i)
  const args = name==='Cork'
    ? [cork,'build',join(here,'Orders.crk'),'--out',out]
    : [fileURLToPath(tsc),join(here,'Orders.ts'),'--strict','--target','ES2022','--module','ES2022',
       '--lib','ES2022','--declaration','--outDir',out]
  const start = performance.now()
  node(...args)
  samples[name].compile.push(performance.now()-start)
  return join(out,'Orders.js')
}

async function bundle(name,entry) {
  const bytes = buildSync({entryPoints:[entry],bundle:true,minify:true,write:false,
    platform:'node',target:'es2022',format:'esm'}).outputFiles[0].contents
  const path = join(dir,name+'.mjs')
  writeFileSync(path,bytes)
  const api = await import(pathToFileURL(path))
  const big = 9007199254740993n
  for (const [xs,total,sorted] of [
    [[],0n,[]],
    [[-9n,-2n],0n,[-9n,-2n]],
    [[big,3n,0n,-1n,3n],big+6n,[-1n,0n,3n,3n,big]]
  ]) {
    Object.freeze(xs)
    assert.equal(api.positive(xs),total,name)
    assert.deepEqual(api.ordered(xs),sorted,name)
  }
  return {api,bytes:bytes.length,gzip:gzipSync(bytes,{level:9}).length}
}

function measure(bundles) {
  const input = Array.from({length:1000},(_,i)=>BigInt((i*73)%401-200))
  const calls = 100
  for (const op of ['positive','ordered']) {
    const expected = bundles.TypeScript.api[op](input)
    assert.deepEqual(bundles.Cork.api[op](input),expected)
    for (let i=0;i<12;i++) for (const name of order(i)) {
      const fn = bundles[name].api[op]
      let result
      const start = performance.now()
      for (let j=0;j<calls;j++) result = fn(input)
      const ms = performance.now()-start
      assert.deepEqual(result,expected)
      if (i>=2) samples[name][op].push(ms)
    }
  }
}

try {
  const entries = {}, bundles = {}, sizes = {}
  for (let i=0;i<(check ? 1 : 6);i++) for (const name of order(i)) entries[name] = compile(name,i)
  for (const name of names) {
    bundles[name] = await bundle(name,entries[name])
    const {bytes,gzip} = bundles[name]
    sizes[name] = {bytes,gzip}
  }
  const report = {checked:names,sizes}
  if (!check) {
    measure(bundles)
    const {compiler,version:corkVersion} = JSON.parse(node(cork,'version','--json'))
    report.environment = {cpu:cpus()[0].model,logical:availableParallelism(),memory:totalmem(),
      platform:platform(),release:release(),arch:process.arch,node:process.version,
      corkVersion,compiler,typescript:node(fileURLToPath(tsc),'--version').trim(),esbuild:version}
    report.samples = samples
    report.medianMs = {}
    for (const name of names) {
      report.medianMs[name] = {}
      for (const [key,values] of Object.entries(samples[name])) {
        const sorted = values.toSorted((a,b)=>a-b)
        const mid = sorted.length/2
        report.medianMs[name][key] = (sorted[mid-1]+sorted[mid])/2
      }
    }
  }
  console.log(JSON.stringify(report,null,2))
} finally {
  rmSync(dir,{recursive:true,force:true})
}
