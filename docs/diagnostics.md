# Diagnostic codes

Look for `diagnostics[].code` in JSON output. Project warnings live in `warnings`. Verification outcomes such as `Failed` are check statuses. See [verification](testing.md) for those.

Start each case in an empty directory. Use UTF-8 with LF and one final newline. If Cork is outside your PATH, replace `cork` with `node /absolute/path/to/lang/cork`. After the fix, replace only the files shown and repeat the command.

Generated from `site/diagnostics.mjs`. Run `node site/diagnostics.mjs` in a checkout to refresh this page.

## AMBIGUOUS_RECORD

The fields alone do not identify one record type.

Run `cork check Main.crk --suggest --json` with these files.

`Main.crk`

~~~cork
type Box = { n: Int }
type Count = { n: Int }
get : () -> Int
get() = do
  x = { n: 1 }
  x.n
end
~~~

**Fix** — Annotate the binding with the intended record type.

`Main.crk`

~~~cork
type Box = { n: Int }
type Count = { n: Int }
get : () -> Int
get() = do
  x: Box = { n: 1 }
  x.n
end
~~~

## AMBIGUOUS_TYPE

The checker cannot infer a concrete type here.

Run `cork check Main.crk --suggest --json` with these files.

`Main.crk`

~~~cork
value : Int
value = length([])
~~~

**Fix** — Give the list an element or annotate its type.

`Main.crk`

~~~cork
value : Int
value = length([1])
~~~

## ARGUMENT_LABEL

An argument label differs from the declaration.

Run `cork check Main.crk --suggest --json` with these files.

`Main.crk`

~~~cork
value : Int
value = clamp(1, 0, high: 2)
~~~

**Fix** — Use the declared label for the lower bound.

`Main.crk`

~~~cork
value : Int
value = clamp(1, low: 0, high: 2)
~~~

## BLOCK_ESCAPE

A caller block would escape its scope or run in a forbidden context.

Run `cork check Main.crk --suggest --json` with these files.

`Main.crk`

~~~cork
use : (do () -> Int) -> Int
use(f) = do
  g = f
  g()
end
~~~

**Fix** — Call the block directly.

`Main.crk`

~~~cork
use : (do () -> Int) -> Int
use(f) = f()
~~~

## CALL_ARITY

The target cannot be called with this many arguments.

Run `cork check Main.crk --suggest --json` with these files.

`Main.crk`

~~~cork
value : Int
value = length()
~~~

**Fix** — Supply one list. A pipeline already supplies argument one.

`Main.crk`

~~~cork
value : Int
value = length([1])
~~~

## CAPABILITY_EXCEEDED

An export requires a service outside its declared bound.

Run `cork check Main.crk --suggest --json` with these files.

`Main.crk`

~~~cork
module Main export (elapsed needs ())
elapsed : Int -> Int needs Clock
elapsed(start) = Clock.now() - start
~~~

**Fix** — Keep the export pure by passing the current time as an argument.

`Main.crk`

~~~cork
module Main export (elapsed needs ())
elapsed : (Int, Int) -> Int
elapsed(start, now) = now - start
~~~

## CATCHALL_WARNING

Five modules import Shared. Project check warns at five importers for Shared, Common, Core or Utils and eight for other names. Look in `warnings`. Exit status stays zero.

Run `cork check . --json` with these files.

`Shared.crk`

~~~cork
module Shared export ()
~~~

`A.crk`

~~~cork
module A export ()
import Shared
~~~

`B.crk`

~~~cork
module B export ()
import Shared
~~~

`C.crk`

~~~cork
module C export ()
import Shared
~~~

`D.crk`

~~~cork
module D export ()
import Shared
~~~

`E.crk`

~~~cork
module E export ()
import Shared
~~~

**Fix** — Remove the unnecessary dependency from E. For genuine dependencies, review which responsibilities belong together.

`E.crk`

~~~cork
module E export ()
~~~

## COMMAND_ERROR

A command failed without a more specific diagnostic. Here the manifest version is unsupported.

Run `cork check . --json` with these files.

`Main.crk`

~~~cork
value : Int
value = 1
~~~

`crk.json`

~~~json
{"version":2,"source":"."}
~~~

**Fix** — Use the supported manifest schema.

`crk.json`

~~~json
{"version":1,"source":"."}
~~~

## DIVISOR

Integer // and % require a nonzero literal divisor.

Run `cork check Main.crk --suggest --json` with these files.

`Main.crk`

~~~cork
half : Int -> Int
half(n) = n // 0
~~~

**Fix** — Use the intended nonzero literal. For variable divisors use `div` or `mod` and handle `None`.

`Main.crk`

~~~cork
half : Int -> Int
half(n) = n // 2
~~~

## IMPURE_CALLBACK

An ordinary callback would need a service or raise a typed failure.

Run `cork check Main.crk --suggest --json` with these files.

`Main.crk`

~~~cork
times : () -> List(Int) needs Clock
times() = map([1], x -> Clock.now())
~~~

**Fix** — Read the clock once before mapping if the items should share a timestamp.

`Main.crk`

~~~cork
times : () -> List(Int) needs Clock
times() = do
  now = Clock.now()
  map([1], x -> now)
end
~~~

## INVALID_DRAFT

The proposed project overlay is invalid. Here it contains no files.

Run `cork check . --drafts request.json --json` with these files.

`Main.crk`

~~~cork
value : Int
value = 1
~~~

`request.json`

~~~json
{"drafts":[]}
~~~

**Fix** — Supply a discovered file and its proposed contents.

`request.json`

~~~json
{"drafts":[{"file":"Main.crk","source":"value : Int\nvalue = 2"}]}
~~~

## INVALID_EDIT

The edit request is invalid. Here the replacement lacks a revision.

Run `cork edit Main.crk --patch request.json --json` with these files.

`Main.crk`

~~~cork
value : Int
value = 1
~~~

`request.json`

~~~json
{"edit":{"match":"1","text":"2"}}
~~~

**Fix** — Copy the current revision from `cork parse Main.crk --json` after reviewing the source. The revision below assumes `Main.crk` ends with one LF. After using Copy code, make sure the saved source includes that newline.

`request.json`

~~~json
{"revision":"a31455228c2efdd0c4f4967b28ec579bd6b118502597ab3e6f25b60cb44eebb9","edit":{"match":"1","text":"2"}}
~~~

## MISSING_EFFECT

The body uses a service or failure absent from the signature.

Run `cork check Main.crk --suggest --json` with these files.

`Main.crk`

~~~cork
now : () -> Int
now() = Clock.now()
~~~

**Fix** — Declare the dependency if callers can provide it.

`Main.crk`

~~~cork
now : () -> Int needs Clock
now() = Clock.now()
~~~

## MISSING_END

A block is still open. Here the inner module needs an end.

Run `cork check Main.crk --suggest --json` with these files.

`Main.crk`

~~~cork
module Main export (Inner)
module Inner export ()
~~~

**Fix** — Close the nested module.

`Main.crk`

~~~cork
module Main export (Inner)
module Inner export ()
end
~~~

## MISSING_SIGNATURE

An equation has no matching preceding signature.

Run `cork check Main.crk --suggest --json` with these files.

`Main.crk`

~~~cork
double(x) = x + x
~~~

**Fix** — Give the function its input and result types.

`Main.crk`

~~~cork
double : Int -> Int
double(x) = x + x
~~~

## MODULE_NOT_FOUND

Import resolution cannot find this module.

Run `cork check Main.crk --suggest --json` with these files.

`Main.crk`

~~~cork
import Texts
~~~

**Fix** — Check spelling, case and source paths. Here the library module is Text.

`Main.crk`

~~~cork
import Text
~~~

## NON_EXHAUSTIVE

Some inputs have no matching branch.

Run `cork check Main.crk --suggest --json` with these files.

`Main.crk`

~~~cork
bit : Bool -> Int
bit(true) = 1
~~~

**Fix** — Handle the other Boolean value.

`Main.crk`

~~~cork
bit : Bool -> Int
bit(true) = 1
bit(false) = 0
~~~

## PRIVATE_NAME

The requested name is unknown or hidden at this module boundary.

Run `cork check Main.crk --suggest --json` with these files.

`Box.crk`

~~~cork
module Box export (size)
hidden : Int
hidden = 1
size : Int
size = hidden
~~~

`Main.crk`

~~~cork
import Box (hidden)
~~~

**Fix** — Import the public name instead.

`Main.crk`

~~~cork
import Box (size)
~~~

## READ_ONLY_VIEW

A published view permits reads only.

Run `cork check Main.crk --suggest --json` with these files.

`Store.crk`

~~~cork
module Store export (stock_view)
owns table stock
publishes view stock_view
~~~

`Main.crk`

~~~cork
import Store
put : Int -> Unit needs Database
put(id) = Store.stock_view.write(id, 1)
~~~

**Fix** — Move the write into the owner and expose an operation for callers.

`Store.crk`

~~~cork
module Store export (stock_view, put)
owns table stock
publishes view stock_view
put : Int -> Unit needs Database
put(id) = stock.write(id, 1)
~~~

`Main.crk`

~~~cork
import Store
put : Int -> Unit needs Database
put(id) = Store.put(id)
~~~

## SIGNATURE_SYNTAX

The parameter or arrow syntax is invalid.

Run `cork check Main.crk --suggest --json` with these files.

`Main.crk`

~~~cork
one : ()
one() = 1
~~~

**Fix** — Give the nullary function a result type.

`Main.crk`

~~~cork
one : () -> Int
one() = 1
~~~

## SOURCE_ERROR

A located source error has no more specific code. Here the equation lacks a right side.

Run `cork check Main.crk --suggest --json` with these files.

`Main.crk`

~~~cork
value : Int
value =
~~~

**Fix** — Complete the expression.

`Main.crk`

~~~cork
value : Int
value = 1
~~~

## STALE_REVISION

The saved bytes differ from the revision used to prepare this edit.

Run `cork edit Main.crk --patch request.json --json` with these files.

`Main.crk`

~~~cork
value : Int
value = 1
~~~

`request.json`

~~~json
{"revision":"846b70cc53a51ba1b5d369e2ae922d02c2babe20b6b2680efebea5c51c6a07e2","edit":{"match":"1","text":"2"}}
~~~

**Fix** — Read the latest file and recheck the match before using its revision from `cork parse Main.crk --json`. The revision below assumes `Main.crk` ends with one LF. After using Copy code, make sure the saved source includes that newline.

`request.json`

~~~json
{"revision":"a31455228c2efdd0c4f4967b28ec579bd6b118502597ab3e6f25b60cb44eebb9","edit":{"match":"1","text":"2"}}
~~~

## TABLE_OWNERSHIP

A different module owns this table.

Run `cork check Main.crk --suggest --json` with these files.

`Store.crk`

~~~cork
module Store export (stock_view)
owns table stock
publishes view stock_view
~~~

`Main.crk`

~~~cork
import Store
get : Int -> Maybe(Int) needs Database
get(id) = Store.stock.read(id)
~~~

**Fix** — Use the published view to read the value.

`Main.crk`

~~~cork
import Store
get : Int -> Maybe(Int) needs Database
get(id) = Store.stock_view.read(id)
~~~

## TEXT_INTERPOLATION

A Text literal contains a placeholder such as `${name}` after escapes are decoded. Cork keeps the placeholder as text. Check reports one entry per matching literal in `warnings`. Exit status stays zero.

Run `cork check . --json` with these files.

`Main.crk`

~~~cork
greet : Text -> Text
greet(name) = "hi ${name}"
~~~

**Fix** — Join with `<>`, using `show` for values that are not Text. To keep the characters, write `"$" <> "{name}"`.

`Main.crk`

~~~cork
greet : Text -> Text
greet(name) = "hi " <> name
~~~

## TYPED_FAILURE

Running main raised an unhandled typed failure.

Run `cork run Main.crk --json` with these files.

`Main.crk`

~~~cork
error Empty
main : () -> Int fails Empty
main() = fail Empty
~~~

**Fix** — Return the intended fallback when empty, or handle the error at the call site.

`Main.crk`

~~~cork
error Empty
main : () -> Int fails Empty
main() = 0
~~~

## TYPE_MISMATCH

The expression has a different type from the one required.

Run `cork check Main.crk --suggest --json` with these files.

`Main.crk`

~~~cork
value : Int
value = "1"
~~~

**Fix** — Use an integer literal for an Int result.

`Main.crk`

~~~cork
value : Int
value = 1
~~~

## UNEXPECTED_END

An end has no matching opener.

Run `cork check Main.crk --suggest --json` with these files.

`Main.crk`

~~~cork
value : Int
value = if true then 1 else 0 end
~~~

**Fix** — Remove the extra end after the else branch.

`Main.crk`

~~~cork
value : Int
value = if true then 1 else 0
~~~

## UNFILLED_HOLE

A placeholder remains in the program.

Run `cork check Main.crk --suggest --json` with these files.

`Main.crk`

~~~cork
value : Int
value = ?answer
~~~

**Fix** — Inspect `cork hole answer Main.crk` and supply an Int.

`Main.crk`

~~~cork
value : Int
value = 1
~~~

## UNKNOWN_DECLARATION

A type, service or error name is unknown.

Run `cork check Main.crk --suggest --json` with these files.

`Main.crk`

~~~cork
value : Integer
value = 1
~~~

**Fix** — Use the declared type name.

`Main.crk`

~~~cork
value : Int
value = 1
~~~

## UNKNOWN_FIELD

The record has no field with that name.

Run `cork check Main.crk --suggest --json` with these files.

`Main.crk`

~~~cork
type Box = { n: Int }
get : Box -> Int
get(x) = x.num
~~~

**Fix** — Use a field declared on Box.

`Main.crk`

~~~cork
type Box = { n: Int }
get : Box -> Int
get(x) = x.n
~~~

## UNKNOWN_NAME

No visible value has this name.

Run `cork check Main.crk --suggest --json` with these files.

`Main.crk`

~~~cork
value : Int
value = lenght([1])
~~~

**Fix** — Correct the spelling or import the definition.

`Main.crk`

~~~cork
value : Int
value = length([1])
~~~
