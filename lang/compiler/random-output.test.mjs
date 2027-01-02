// A program that does not use Random must build exactly as it did before Random
// joined the prelude. The digests below were made by that compiler (5243e07),
// over every generated .js and .d.ts except the runtime. A later change that
// alters generated code on purpose replaces them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from './build.mjs'

const color = 'type Color do\n  Red\n  Green\nend\nf : () -> Color\nf() = Red\n'
const range = 'error InvalidRange(Text)\ng : () -> Unit fails InvalidRange\ng() = fail InvalidRange("x")\n'
const random = 'service Random do\n  int : (Int, Int) -> Int\nend\nh : () -> Int needs Random\nh() = Random.int(1, 2)\n'
const shapes = {
  'no header':{App:color},
  'own InvalidRange':{App:color+range},
  'own Random service':{App:color+random},
  'type named Random':{App:color+'type Random = { seed: Int }\ng : () -> Random\ng() = { seed: 1 }\n'},
  'constructor named Random':{App:color+'type Kind do\n  Random\nend\ng : () -> Kind\ng() = Random\n'},
  'foreign uuid':{App:color+'foreign "host:ids" do\n  uuid : () -> Text needs Js fails JsError, BadData\nend\n'},
  'functions named int, uuid and short_id':{App:'int : Int -> Int\nint(x) = x\nuuid : () -> Int\nuuid() = int(1)\nshort_id : () -> Int\nshort_id() = uuid()\n'},
  'error already in the prelude':{App:'error Timeout(Text)\n'+range},
  'header':{App:'module App export (Color, f, g, InvalidRange)\n'+color+range+random},
  'imports':{App:'module App export (main)\nimport Dice (roll, InvalidRange)\nmain : () -> Int fails InvalidRange\nmain() = roll()\n',
    Dice:'module Dice export (roll, InvalidRange)\nerror InvalidRange(Int)\nroll : () -> Int fails InvalidRange\nroll() = fail InvalidRange(1)\n'}
}
const digests = {
  'no header':'dd6c726b0a40fefbcefd6e72f4e38e0b582511c9eb24d9bff0583e44f63ad80c',
  'own InvalidRange':'7a6c256b556ded918fd84edb4e7cd93fc33c65ae73f49eca043ca7a923c78f08',
  'own Random service':'13637810afdc3afcb00d350e4b4977c199290f4953b9412dd26749f13a9e929e',
  'type named Random':'dc1df341c97403d7602b63a07f2fdb4c44a82e9e258243174ba21dcf1acb9d6e',
  'constructor named Random':'0ed4ddc49eeb5f958bfab317c96d53275581b77d818afa253c5d3bb25eb9cab7',
  'foreign uuid':'04c34e96f35f37987538069d74bb00e92124b6ea2fd158cd9188140e82e34528',
  'functions named int, uuid and short_id':'bb2a331a36f7597a47ef4e2b8112d0fe8a23b2039a23965698e9e8db118cdba6',
  'error already in the prelude':'3f030e0c24b0e6e1d0a700962c2c6221183652a87acb9e41125c2a459ca1b479',
  'header':'c1bb99b42d0e5381e72c9b838815061287d745a6a6dc978c373d51e3f3420006',
  'imports':'affd2d954b1b6cb07f6578252750658fb56cf9bdb8a68cb0e28dc4be377ecf17'
}

for (const [what,files] of Object.entries(shapes))
  test('output is unchanged for a program without Random: '+what,t => {
    const dir = mkdtempSync(join(tmpdir(),'cork-random-output-'))
    t.after(() => rmSync(dir,{recursive:true,force:true}))
    for (const [name,source] of Object.entries(files)) writeFileSync(join(dir,name+'.crk'),source)
    const out = join(dir,'out'), hash = createHash('sha256')
    build(join(dir,'App.crk'),{out})
    for (const name of readdirSync(out).sort())
      if (!name.startsWith('crk_runtime')) hash.update(name+'\0'+readFileSync(join(out,name),'utf8'))
    assert.equal(hash.digest('hex'),digests[what])
  })
