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
  let answer, received
  const callback = (...args) => {
    assert.ok(args.at(-1) instanceof AbortSignal)
    received = args.slice(0,-1)
    return answer()
  }
  const app = await start({Zones:host_zones,Js:real_js},{host:{time_zone:{to_zone:callback,resolve:callback,format:callback}}})
  t.after(() => app.stop())
  const variant = (tag,...args) => ({tag,args})
  const failed = (tag,reason) => ({tag:'Err',args:[variant(tag,reason)]})
  const local = {year:2027n,month:4n,day:4n,hour:2n,minute:30n,second:0n,millisecond:0n}
  const zoned = {local,offset_seconds:36000n}
  const calls = {
    convert:[() => app.convert(0n,'Z'),zoned,zoned,'instant out of range',[0n,'Z']],
    find:[() => app.find(local,'Z'),variant('Repeated',1,2),variant('Repeated',1n,2n),'no such date or time',
      [local,'Z']],
    show_time:[() => app.show_time(0n,'Z','xx',variant('TimeOnly')),'12:00','12:00','instant out of range',
      [0n,'Z','xx',variant('TimeOnly')]]
  }
  for (const [name,[call,value,expected,reason,request]] of Object.entries(calls)) {
    for (const [reply,result] of [
      [() => variant('Done',value),{tag:'Ok',args:[expected]}],
      [() => variant('NoZone'),failed('UnknownZone','Z')],
      // Only the fixed phrase reaches the caller, whatever the host wrote.
      [() => variant('Invalid','synthetic host detail'),failed('InvalidTime',reason)],
      [() => Promise.reject(new Error('secret')),failed('ZoneFailure','time zone adapter failed')],
      // A broken host stays within the declared failures and its message is not repeated.
      [() => { throw new Error('secret') },failed('ZoneFailure','time zone adapter failed')],
      [() => variant('Done'),failed('ZoneFailure','time zone adapter failed')],
      [() => variant('NoLocale'),name === 'show_time' ? failed('UnknownLocale','xx') :
        failed('ZoneFailure','time zone adapter failed')]
    ]) {
      answer = reply
      assert.deepEqual(await call(),result,name)
      assert.deepEqual(received,request,name)
    }
  }

  // A well-shaped answer that no clock or calendar could give is a broken host.
  const broken = failed('ZoneFailure','time zone adapter failed')
  const first = -62135596800000n, last = 253402300799999n, day = 86400000n
  const check = async (name,value,result) => {
    answer = () => variant('Done',value)
    assert.deepEqual(await calls[name][0](),result,name+' '+String(Object.values(value.local ?? value.args)))
  }
  for (const wrong of [{year:0n},{year:10000n},{month:0n},{month:13n},{day:0n},{day:30n,month:2n},
    {day:29n,month:2n},{day:31n,month:4n},{hour:-1n},{hour:24n},{minute:60n},{second:60n},{millisecond:1000n}])
    await check('convert',{local:{...local,...wrong},offset_seconds:0n},broken)
  for (const offset of [86400n,-86400n,10n**30n])
    await check('convert',{local,offset_seconds:offset},broken)
  const leap = {local:{...local,year:2000n,month:2n,day:29n},offset_seconds:-57360n}
  await check('convert',leap,{tag:'Ok',args:[leap]})
  for (const wrong of [variant('Unique',10n**30n),variant('Unique',first-day-1n),variant('Unique',last+day+1n),
    variant('Repeated',3n,2n),variant('Skipped',1n,1n),variant('Repeated',0n,10n**30n),
    variant('Skipped',-(10n**30n),0n)])
    await check('find',wrong,broken)
  // A local time at either end of the calendar can fall just outside it in UTC.
  for (const edge of [variant('Unique',first-day),variant('Skipped',first,last+day)])
    await check('find',edge,{tag:'Ok',args:[edge]})
})
