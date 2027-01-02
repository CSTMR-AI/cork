import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { enAU, de } from 'date-fns/locale'
import { build } from '../compiler/build.mjs'
import { intlOffsets, timeZones } from './time-zone.mjs'
import { fakeOffsets } from './time-zone-fake.mjs'

const utc = Date.UTC
const melbourne = 'Australia/Melbourne'
const rules = fakeOffsets({[melbourne]:{initial:39600,
  changes:[[utc(2027,3,3,16),36000],[utc(2027,9,2,16),39600]]}})
const local = (month,day,hour,minute = 0) =>
  ({year:2027n,month:BigInt(month),day:BigInt(day),hour:BigInt(hour),minute:BigInt(minute),second:0n,millisecond:0n})
const ok = value => ({tag:'Ok',args:[value]})
const failed = (tag,reason) => ({tag:'Err',args:[{tag,args:[reason]}]})
const variant = (tag,...args) => ({tag,args})

// The program under test reaches the adapter through the Cork provider.
async function client(t,host) {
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
  const app = await start({Zones:host_zones,Js:real_js},{host:{time_zone:host}})
  t.after(() => app.stop())
  return app
}

// The same contract runs on the runtime's zone data and on fixed rules.
for (const [name,offsets] of [['runtime zones',intlOffsets()],['fake zones',rules]]) {
  const start = t => client(t,timeZones({locales:{'en-AU':enAU,de},offsets}))

  test(name+' converts instants on both sides of a change',async t => {
    const app = await start(t)
    const at = async ms => {
      const {args:[zoned]} = await app.convert(BigInt(ms),melbourne)
      return [Number(zoned.local.hour),Number(zoned.local.minute),Number(zoned.offset_seconds)]
    }
    assert.deepEqual(await at(utc(2027,3,3,15,59)),[2,59,39600])
    assert.deepEqual(await at(utc(2027,3,3,16)),[2,0,36000])
    assert.deepEqual(await at(utc(2027,9,2,15,59)),[1,59,36000])
    assert.deepEqual(await at(utc(2027,9,2,16)),[3,0,39600])
  })

  test(name+' resolves unique, skipped and repeated local times',async t => {
    const app = await start(t)
    const find = time => app.find(time,melbourne)
    assert.deepEqual(await find(local(1,1,12)),ok(variant('Unique',BigInt(utc(2027,0,1,1)))))
    // 02:30 on 3 October does not exist: 01:30 at +10:00 or 03:30 at +11:00.
    assert.deepEqual(await find(local(10,3,2,30)),
      ok(variant('Skipped',BigInt(utc(2027,9,2,15,30)),BigInt(utc(2027,9,2,16,30)))))
    // 02:30 on 4 April happens at +11:00 and again at +10:00.
    assert.deepEqual(await find(local(4,4,2,30)),
      ok(variant('Repeated',BigInt(utc(2027,3,3,15,30)),BigInt(utc(2027,3,3,16,30)))))
  })

  test(name+' rejects unknown zones, locales and times as typed failures',async t => {
    const app = await start(t)
    for (const zone of ['Australia/Nowhere','+10:00','Australia/Melbourne+05']) {
      assert.deepEqual(await app.convert(0n,zone),failed('UnknownZone',zone))
      assert.deepEqual(await app.find(local(1,1,0),zone),failed('UnknownZone',zone))
      assert.deepEqual(await app.show_time(0n,zone,'de',variant('TimeOnly')),failed('UnknownZone',zone))
    }
    for (const locale of ['fr','constructor'])
      assert.deepEqual(await app.show_time(0n,melbourne,locale,variant('TimeOnly')),failed('UnknownLocale',locale))
    for (const time of [local(2,30,0),local(1,1,24),{...local(1,1,0),year:10000n}])
      assert.deepEqual(await app.find(time,melbourne),failed('InvalidTime','no such date or time'))
    for (const instant of [10n**20n,BigInt(utc(9999,11,31,23))])
      assert.deepEqual(await app.convert(instant,melbourne),failed('InvalidTime','instant out of range'))
  })

  test(name+' formats for the locales the host supplies',async t => {
    const app = await start(t)
    const show = (locale,shape) => app.show_time(BigInt(utc(2027,3,3,15,30)),melbourne,locale,shape)
    const style = tag => variant(tag)
    assert.deepEqual(await show('en-AU',variant('DateOnly',style('Short'))),ok('04/04/2027'))
    assert.deepEqual(await show('en-AU',variant('DateOnly',style('Full'))),ok('Sunday, 4 April 2027'))
    assert.deepEqual(await show('de',variant('DateOnly',style('Long'))),ok('4. April 2027'))
    assert.deepEqual(await show('en-AU',variant('DateAndTime',style('Medium'))),ok('4 Apr 2027, 2:30 AM'))
    assert.deepEqual(await show('de',variant('TimeOnly')),ok('02:30'))
  })
}

test('reads historical offsets exactly',() => {
  const offsets = intlOffsets()
  assert.equal(offsets('Europe/Dublin',utc(1900,0,1)),-1521)
  assert.equal(offsets('Africa/Monrovia',utc(1970,0,1)),-2670)
  assert.equal(offsets(melbourne,utc(1890,0,1)),34792)
  assert.equal(offsets('UTC',0),0)
})

test('does not depend on the system time zone',() => {
  const script = `import {timeZones} from ${JSON.stringify(new URL('./time-zone.mjs',import.meta.url).href)}
    import {enAU} from 'date-fns/locale'
    const zones = timeZones({locales:{'en-AU':enAU}})
    process.stdout.write(JSON.stringify([zones.to_zone(0,'Europe/London'),
      zones.resolve({year:2027,month:10,day:3,hour:2,minute:30,second:0,millisecond:0},'Australia/Melbourne'),
      zones.format(${utc(2027,9,2,16,30)},'Australia/Melbourne','en-AU',{tag:'DateAndTime',args:[{tag:'Short'}]})]))`
  const run = TZ => execFileSync(process.execPath,['--input-type=module','-e',script],
    {cwd:fileURLToPath(new URL('.',import.meta.url)),env:{...process.env,TZ},encoding:'utf8'})
  const expected = run('UTC')
  assert.match(expected,/03\/10\/2027, 3:30 AM/)
  for (const zone of ['Australia/Melbourne','America/New_York','Pacific/Apia']) assert.equal(run(zone),expected)
})

test('refuses names outside the IANA database in every callback and keeps its aliases',async t => {
  const app = await client(t,timeZones({locales:{de}}))
  // ICU reads these as zones of its own choosing: BST as Dhaka, IST as Calcutta.
  for (const zone of ['BST','CST','IST','PST','bst','SystemV/PST8','US/Pacific-New']) {
    assert.deepEqual(await app.convert(0n,zone),failed('UnknownZone',zone))
    assert.deepEqual(await app.find(local(1,1,0),zone),failed('UnknownZone',zone))
    assert.deepEqual(await app.show_time(0n,zone,'de',variant('TimeOnly')),failed('UnknownZone',zone))
  }
  for (const zone of ['UTC','GMT','Etc/GMT+5','EST','Asia/Kolkata','US/Pacific','europe/london'])
    assert.equal((await app.convert(0n,zone)).tag,'Ok',zone)
})

test('a non-ASCII name stays unknown after its ASCII twin is cached',() => {
  const offsets = intlOffsets()
  const kelvin = 'Asia/\u212Aolkata'
  assert.equal(offsets(kelvin,0),undefined)
  assert.equal(offsets('Asia/Kolkata',0),19800)
  assert.equal(offsets(kelvin,0),undefined)
})

test('the fake refuses schedules that resolve could misread',() => {
  const schedule = (...changes) => () => fakeOffsets({Test:{initial:0,changes}})
  // One hour at +01:00 fits between the samples resolve takes.
  assert.throws(schedule([0,3600],[3600000,0]),/four days/)
  assert.throws(schedule([4*86400000,0],[0,3600]),/four days/)
  assert.throws(schedule([0,86400]),/under a day/)
  assert.throws(() => fakeOffsets({Test:{initial:-86400}}),/under a day/)
})

test('the fake resolves changes four days apart',() => {
  const apart = 4*86400000
  const zones = timeZones({offsets:fakeOffsets({Test:{initial:0,changes:[[0,3600],[apart,0]]}})})
  const time = (date,hour,minute) => ({year:1970,month:1,day:date,hour,minute,second:0,millisecond:0})
  assert.deepEqual(zones.resolve(time(1,0,30),'Test'),{tag:'Done',args:[{tag:'Skipped',args:[-1800000,1800000]}]})
  assert.deepEqual(zones.resolve(time(5,0,30),'Test'),{tag:'Done',args:[{tag:'Repeated',args:[apart-1800000,apart+1800000]}]})
})
