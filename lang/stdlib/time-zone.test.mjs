import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { build } from '../compiler/build.mjs'

test('the host provider maps every answer to a declared result',async t => {
  const dir = mkdtempSync(join(tmpdir(),'cork-zone-'))
  t.after(() => rmSync(dir,{recursive:true,force:true}))
  writeFileSync(join(dir,'Client.crk'),`module Client export (convert, find, show_time)
import TimeZoneHost
import TimeZone (Zones, LocalTime(..), Zoned(..), Resolution(..), Shape(..), UnknownZone, UnknownLocale, InvalidTime, ZoneFailure)
convert : (Int, Text) -> Zoned needs Zones fails UnknownZone, InvalidTime, ZoneFailure
convert(instant, zone) = Zones.to_zone(instant, zone)
find : (LocalTime, Text) -> Resolution needs Zones fails UnknownZone, InvalidTime, ZoneFailure
find(time, zone) = Zones.resolve(time, zone)
show_time : (Int, Text, Text, Shape) -> Text needs Zones fails UnknownZone, UnknownLocale, InvalidTime, ZoneFailure
show_time(instant, zone, locale, shape) = Zones.format(instant, zone, locale, shape)
`)
  build(join(dir,'Client.crk'))
  const load = name => import(pathToFileURL(join(dir,'out',name)))
  const [{start},{host_zones},{real_js}] = await Promise.all(['Client.js','TimeZoneHost.js','crk_runtime.js'].map(load))
  let answer
  const callback = (...args) => { assert.ok(args.at(-1) instanceof AbortSignal); return answer() }
  const app = await start({Zones:host_zones,Js:real_js},{host:{time_zone:{to_zone:callback,resolve:callback,format:callback}}})
  t.after(() => app.stop())
  const variant = (tag,...args) => ({tag,args})
  const failed = (tag,reason) => ({tag:'Err',args:[variant(tag,reason)]})
  const local = {year:2027n,month:4n,day:4n,hour:2n,minute:30n,second:0n,millisecond:0n}
  const zoned = {local,offset_seconds:36000n}
  const calls = {
    convert:[() => app.convert(0n,'Z'),zoned,zoned],
    find:[() => app.find(local,'Z'),variant('Repeated',1,2),variant('Repeated',1n,2n)],
    show_time:[() => app.show_time(0n,'Z','xx',variant('TimeOnly')),'12:00','12:00']
  }
  for (const [name,[call,value,expected]] of Object.entries(calls)) {
    for (const [reply,result] of [
      [() => variant('Done',value),{tag:'Ok',args:[expected]}],
      [() => variant('NoZone'),failed('UnknownZone','Z')],
      [() => variant('Invalid','no such date or time'),failed('InvalidTime','no such date or time')],
      // A broken host stays within the declared failures and its message is not repeated.
      [() => { throw new Error('secret') },failed('ZoneFailure','time zone adapter failed')],
      [() => variant('Done'),failed('ZoneFailure','time zone adapter failed')],
      [() => variant('NoLocale'),name === 'show_time' ? failed('UnknownLocale','xx') :
        failed('ZoneFailure','time zone adapter failed')]
    ]) {
      answer = reply
      assert.deepEqual(await call(),result,name)
    }
  }
})
