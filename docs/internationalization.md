# Internationalize a receipt with JavaScript

A sale closes at midnight UTC on January 1. A buyer in Los Angeles sees December 31. Both dates are correct. Decide whether each field represents **an instant** shared across time zones or **a civil date** such as a birthday before choosing a formatter.

This example displays a closing instant, a quantity, a USD total and a sorted list of names. Cork validates the date and converts cents. The [JavaScript host](javascript.md) chooses the language, time zone and collation. Use Node.js 24 with full ICU data and [put Cork on your path](getting-started.md#install-in-an-application). Work in an empty directory.

## Define the boundary

Save `Receipt.crk`. The bundled `Date` module handles Gregorian dates from year 1 through 9999. `Date.parse` returns a `Maybe`. Keep the opaque date in Cork and pass Unix milliseconds to the host. This application defines closing time as the start of the supplied day **in UTC**.

~~~cork host
module Receipt export (receipt, InvalidDay)
import Date
import Number

error InvalidDay

foreign "host:locale" do
  render : (Int, Int, Decimal, List(Text)) -> Text needs Js fails JsError, BadData
end

closing : Text -> Maybe(Int)
closing(day) = map(Date.parse(day), Date.start_utc)

receipt : (Text, Int, Int, List(Text)) -> Text needs Js fails InvalidDay, JsError, BadData
receipt(day, quantity, cents, names) = match closing(day) do
  None -> fail InvalidDay
  Some(ms) -> render(ms, quantity, Number.from_cents(cents), names)
end

test "calendar and cents" do
  expect closing("2024-01-01") == Some(1704067200000)
  expect closing("2023-02-29") == None
  expect Number.from_cents(1250) == 12.50d
end
~~~

~~~sh
cork check Receipt.crk --suggest --json
cork verify Receipt.crk --all --fresh
cork build Receipt.crk
~~~

For a birthday, preserve the day with `Date.iso`. If you use `Date.start_utc` to carry a civil date to `Intl.DateTimeFormat`, format it in UTC too. To schedule a meeting at a local wall time, resolve the zone and any skipped or repeated hour in the host before passing an instant. `Date.at_utc` gives the UTC calendar day of an instant. It has no zone argument.

## Supply the locale service

Save `receipt.mjs` beside the Cork file. Create formatters once per set of display preferences. The currency comes from the order's denomination. Changing the locale changes its presentation and never converts the amount.

~~~js
import assert from 'node:assert/strict'
import { start } from './out/Receipt.js'
import { decimalToString, real_js, toSafeNumber, unwrap, withApp } from './out/crk_runtime.js'

function display(locale, timeZone) {
  const date = new Intl.DateTimeFormat(locale, { timeZone, dateStyle: 'medium' })
  const number = new Intl.NumberFormat(locale)
  const price = new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD' })
  const collator = new Intl.Collator(locale, { usage: 'sort' })
  return {
    render(ms, quantity, amount, names, signal) {
      signal.throwIfAborted()
      const when = date.format(toSafeNumber(ms))
      const total = price.format(decimalToString(amount))
      const people = [...names].sort(collator.compare).join(', ')
      return [when, number.format(quantity), total, people].join(' · ')
    }
  }
}

const host = { locale: display('en-US', 'America/Los_Angeles') }
await withApp(start({ Js: real_js }, { host }), async app => {
  const args = ['2024-01-01', 1234n, 1250n, ['Zoë', 'Åsa']]
  console.log(unwrap(await app.receipt(...args)))
  const invalid = await app.receipt('2023-02-29', 1n, 0n, [])
  assert.equal(invalid.args[0].tag, 'InvalidDay')

  const utc = app.withHost({ locale: display('en-US', 'UTC') })
  assert.match(unwrap(await utc.receipt(...args)), /^Jan 1, 2024/)
  const stub = app.withHost({ locale: { render: ms => String(ms) } })
  assert.equal(unwrap(await stub.receipt(...args)), '1704067200000')
  const broken = app.withHost({ locale: { render: () => 42 } })
  assert.equal((await broken.receipt(...args)).args[0].tag, 'BadData')
})
~~~

~~~sh
node receipt.mjs
~~~

With the English locale data used here the line reads `Dec 31, 2023 · 1,234 · $12.50 · Åsa, Zoë`. Try `sv-SE` and compare the position of Å. The separators and order of fields in the line are still hard-coded. For a translated message, let the host select a translation and interpolate the formatted fields.

- **Numbers and money.** `Int` arrives as `bigint`. Only the timestamp needs conversion to a safe JS number. `decimalToString` keeps six fractional places and Node 24 accepts the decimal string in `format`. Use the right minor unit for your currency. `Number.from_cents` assumes hundredths. Decide how to round in the business rule before formatting.
- **Collation.** Cork's built-in ordering for `Text` compares Unicode scalar values. A locale can order names differently or treat two strings as equivalent. Sort a copy for display. Keep stable IDs for identity and add a tie-breaker if input order can vary.
- **Failures.** A thrown callback error becomes `JsError`. A return value of the wrong shape gives `BadData`. Inspect the result before `unwrap` if you want to recover. Invalid formatter options can also throw during host setup, before Cork runs.

## Know what you verified

`cork verify` exercises the pure test above. The separate Node command runs the real callback, changes zones and substitutes a predictable callback without changing the Cork module. The `Js` requirement makes the dependency visible. A passing Cork law about cents says nothing about the host's currency symbol.

Record the locale, zone, currency, options and host versions for display tests. Check `process.versions.icu` and `process.versions.tz` in Node. Locale data, time-zone rules and fallback locales can vary across machines. Pin the environment for snapshots, or test the parts you depend on with `formatToParts`. Keep canonical values for storage and [verification](../lang/verify/README.md).
