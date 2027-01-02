// date-fns behind the "host:time_zone" callbacks of TimeZoneHost. The
// application installs date-fns and @date-fns/tz and supplies its locales.
import { TZDate } from '@date-fns/tz'
import { format } from 'date-fns'

const fields = ['year','month','day','hour','minute','second','millisecond']
const patterns = ['P','PP','PPP','PPPP']
const styles = ['Short','Medium','Long','Full']
const day = 86400000
const done = value => ({tag:'Done',args:[value]})
const invalid = reason => ({tag:'Invalid',args:[reason]})
const noZone = {tag:'NoZone',args:[]}

// Offsets come from Intl. tzOffset in @date-fns/tz 1.5.0 drops the sign of
// offsets between -01:00 and 00:00 and accepts any text containing one.
export function intlOffsets() {
  const formats = new Map()
  return (zone,instant) => {
    // Intl names are case insensitive, so the cache holds one entry per zone.
    const key = zone.toLowerCase()
    let zoneFormat = formats.get(key)
    if (!zoneFormat) {
      if (/^[+-]/.test(zone)) return
      try { zoneFormat = new Intl.DateTimeFormat('en-US',{timeZone:zone,timeZoneName:'longOffset'}) }
      catch { return }
      formats.set(key,zoneFormat)
    }
    const text = zoneFormat.formatToParts(instant).find(part => part.type === 'timeZoneName').value
    const [,sign,hours,minutes,seconds = 0] = /([+-])(\d\d):(\d\d)(?::(\d\d))?/.exec(text) ?? [,'+',0,0]
    return (sign === '-' ? -1 : 1)*(hours*3600 + minutes*60 + +seconds)
  }
}

// A wall clock reading as if it were UTC.
function wall({year,month,day:date,hour,minute,second,millisecond}) {
  const at = new Date(0)
  at.setUTCFullYear(Number(year),Number(month)-1,Number(date))
  at.setUTCHours(Number(hour),Number(minute),Number(second),Number(millisecond))
  return at.getTime()
}
function reading(ms) {
  const at = new Date(ms)
  const values = [at.getUTCFullYear(),at.getUTCMonth()+1,at.getUTCDate(),at.getUTCHours(),
    at.getUTCMinutes(),at.getUTCSeconds(),at.getUTCMilliseconds()]
  return Object.fromEntries(fields.map((name,i) => [name,values[i]]))
}
const supported = ms => { const year = new Date(ms).getUTCFullYear(); return year >= 1 && year <= 9999 }

export function timeZones({locales = {},offsets = intlOffsets()} = {}) {
  // Give the local reading of an instant, or the answer that refuses it.
  function local(instant,zone) {
    const ms = Number(instant)
    const offset = offsets(zone,supported(ms) ? ms : 0)
    if (offset === undefined) return {refused:noZone}
    if (!supported(ms) || !supported(ms + offset*1000)) return {refused:invalid('instant out of range')}
    return {offset,wall:ms + offset*1000}
  }
  return {
    to_zone(instant,zone) {
      const {refused,offset,wall:at} = local(instant,zone)
      return refused ?? done({local:reading(at),offset_seconds:offset})
    },
    resolve(time,zone) {
      if (offsets(zone,0) === undefined) return noZone
      const naive = wall(time), actual = reading(naive)
      if (!supported(naive) || fields.some(name => actual[name] !== Number(time[name])))
        return invalid('no such date or time')
      // No zone changes its offset twice within these four days in practice.
      const near = [-2*day,0,2*day].map(step => offsets(zone,naive+step))
      const found = [...new Set(near.map(offset => naive - offset*1000)
        .filter(at => at + offsets(zone,at)*1000 === naive))].sort((a,b) => a-b)
      if (found.length === 1) return done({tag:'Unique',args:found})
      if (found.length) return done({tag:'Repeated',args:[found[0],found.at(-1)]})
      return done({tag:'Skipped',args:[naive - Math.max(...near)*1000,naive - Math.min(...near)*1000]})
    },
    format(instant,zone,locale,shape) {
      const {refused,wall:at} = local(instant,zone)
      if (refused) return refused
      if (!Object.hasOwn(locales,locale)) return done({tag:'NoLocale',args:[]})
      const date = patterns[styles.indexOf(shape.args[0]?.tag)]
      const pattern = shape.tag === 'TimeOnly' ? 'p' : shape.tag === 'DateOnly' ? date : date+'p'
      // The shifted instant read in UTC shows the wall clock of the zone.
      const text = format(new TZDate(at,'UTC'),pattern,{locale:locales[locale]})
      return done({tag:'Formatted',args:[text]})
    }
  }
}
