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
  // A reading as Unix milliseconds, as if its clock showed UTC.
  const wall = ({year,month,day,hour,minute,second,millisecond}) => {
    const at = new Date(0)
    at.setUTCFullYear(Number(year),Number(month)-1,Number(day))
    at.setUTCHours(Number(hour),Number(minute),Number(second),Number(millisecond))
    return BigInt(at.getTime())
  }
  const zoned = {local,offset_seconds:36000n}
  const instant = wall(local)-36000000n
  const pair = [wall(local)-39600000n,wall(local)-36000000n]
  const calls = {
    convert:[() => app.convert(instant,'Z'),zoned,zoned,[instant,'Z']],
    find:[() => app.find(local,'Z'),variant('Repeated',...pair.map(Number)),variant('Repeated',...pair),
      [local,'Z']],
    show_time:[() => app.show_time(0n,'Z','xx',variant('TimeOnly')),'12:00','12:00',
      [0n,'Z','xx',variant('TimeOnly')]]
  }
  for (const [name,[call,value,expected,request]] of Object.entries(calls)) {
    for (const [reply,result] of [
      [() => variant('Done',value),{tag:'Ok',args:[expected]}],
      [() => variant('NoZone'),failed('UnknownZone','Z')],
      // The request is a possible one, so a host cannot refuse it as invalid.
      [() => variant('Invalid','synthetic host detail'),failed('ZoneFailure','time zone adapter failed')],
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

  // An answer must be possible for the request, whatever the zone's rules are.
  const broken = failed('ZoneFailure','time zone adapter failed')
  const first = wall({...local,year:1n,month:1n,day:1n,hour:0n,minute:0n})
  const last = wall({year:9999n,month:12n,day:31n,hour:23n,minute:59n,second:59n,millisecond:999n})
  const day = 86400000n
  const check = async (call,value,result,label) => {
    answer = () => variant('Done',value)
    assert.deepEqual(await call(),result,label)
  }
  const ok = value => ({tag:'Ok',args:[value]})
  const reading = ms => {
    const at = new Date(Number(ms))
    return {year:BigInt(at.getUTCFullYear()),month:BigInt(at.getUTCMonth()+1),day:BigInt(at.getUTCDate()),
      hour:BigInt(at.getUTCHours()),minute:BigInt(at.getUTCMinutes()),second:BigInt(at.getUTCSeconds()),
      millisecond:BigInt(at.getUTCMilliseconds())}
  }

  // to_zone: the reading is the requested instant plus the offset.
  const converts = async (at,value,expected) => check(() => app.convert(at,'Z'),value,
    expected ? ok(value) : broken,'to_zone '+at+' '+String(Object.values(value.local))+' '+value.offset_seconds)
  const consistent = async (fields,offset,expected) =>
    converts(wall(fields)-offset*1000n,{local:fields,offset_seconds:offset},expected)
  for (const offset of [0n,-57360n,45900n,86399n,-86399n]) await consistent(local,offset,true)
  for (const offset of [86400n,-86400n]) await consistent(local,offset,false)
  // Every reading agrees with its instant across the whole calendar, leap years included.
  for (let at = first; at < last; at += (last-first)/331n) await converts(at,{local:reading(at),offset_seconds:0n},true)
  for (const date of [[1n,1n,1n],[1600n,2n,29n],[1900n,2n,28n],[1900n,3n,1n],[2000n,2n,29n],[9999n,12n,31n]])
    await consistent({...local,year:date[0],month:date[1],day:date[2]},0n,true)
  // The instant agrees with each of these readings as a computer would roll them over.
  for (const wrong of [{year:0n},{year:10000n},{month:0n},{month:13n},{day:0n},{day:30n,month:2n},
    {day:29n,month:2n},{day:29n,month:2n,year:1900n},{day:31n,month:4n},{hour:-1n},{hour:24n},{minute:60n},
    {second:60n},{millisecond:1000n}])
    await consistent({...local,...wrong},0n,false)
  const ten = {...local,year:1970n,month:1n,day:1n,hour:10n,minute:0n}
  await converts(0n,{local:ten,offset_seconds:3600n},false)
  for (const at of [instant+1n,instant-3600000n,wall(local)+36000000n,instant/1000n,10n**20n])
    await converts(at,zoned,false)

  // resolve: every instant is a whole number of seconds, under a day, from the reading.
  const finds = async (time,value,expected) => check(() => app.find(time,'Z'),value,
    expected ? ok(value) : broken,'resolve '+value.tag+' '+String(value.args))
  const naive = wall(local)
  for (const at of [naive,naive-day+1000n,naive+day-1000n]) await finds(local,variant('Unique',at),true)
  for (const at of [0n,naive/1000n,naive+1n,naive-500n,naive-day,naive+day,10n**30n])
    await finds(local,variant('Unique',at),false)
  for (const tag of ['Skipped','Repeated']) {
    await finds(local,variant(tag,...pair),true)
    for (const args of [[pair[1],pair[0]],[pair[0],pair[0]],[0n,last],[pair[0],naive+day],[naive-day,pair[1]],
      [pair[0],pair[1]+1n]]) await finds(local,variant(tag,...args),false)
  }
  // Readings at either end of the calendar can fall just outside it in UTC.
  await finds(reading(first),variant('Unique',first-36000000n),true)
  await finds(reading(last),variant('Skipped',last-3600000n,last+36000000n),true)
  // No answer is possible for a reading that does not exist.
  const never = {...local,month:2n,day:30n}
  await finds(never,variant('Unique',wall(never)),false)

  // Invalid: a host may refuse only a request that may be impossible. The fixed
  // phrase reaches the caller, whatever the host wrote.
  const refuses = async (label,call,reason,expected) => {
    answer = () => variant('Invalid','synthetic host detail')
    assert.deepEqual(await call(),expected ? failed('InvalidTime',reason) : broken,label)
  }
  // An offset can carry an instant within a day of either end out of the supported years.
  for (const [at,expected] of [[0n,false],[first+day,false],[last-day,false],[first+day-1n,true],
    [last-day+1n,true],[first-1n,true],[10n**20n,true]]) {
    await refuses('to_zone '+at,() => app.convert(at,'Z'),'instant out of range',expected)
    await refuses('format '+at,() => app.show_time(at,'Z','xx',variant('TimeOnly')),
      'instant out of range',expected)
  }
  for (const [time,expected] of [[local,false],[reading(first),false],[reading(last),false],
    [never,true],[{...local,year:0n},true],[{...local,year:10000n},true],[{...local,hour:24n},true]])
    await refuses('resolve '+String(Object.values(time)),() => app.find(time,'Z'),'no such date or time',expected)

  // format: only a supported instant can be formatted, and never as nothing.
  const formats = (at,value,expected) => check(() => app.show_time(at,'Z','xx',variant('TimeOnly')),value,
    expected ? ok(value) : broken,'format '+at+' '+JSON.stringify(value))
  await formats(first-36000000n,'12:00',true)
  await formats(last+36000000n,'12:00',true)
  for (const text of ['',' ','\t\n']) await formats(0n,text,false)
  for (const at of [first-day-1n,last+day+1n,10n**20n]) await formats(at,'12:00',false)
})
