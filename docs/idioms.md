# How do I write this in Cork?

Start with the task you want to express. Each Cork example stands alone. Run a `main` with `cork run FILE` or check the claims with `cork verify FILE`. For spellings and precedence, use the [syntax reference](syntax.md).

- [Habits to drop](#habits-to-drop)
- [Variables](#how-do-i-declare-or-change-a-variable) · [Conditions](#how-do-i-choose-between-branches) · [Early return](#how-do-i-return-early) · [Strings](#how-do-i-build-a-string)
- [Loops](#how-do-i-write-a-for-or-while-loop) · [Map, filter and fold](#how-do-i-map-filter-and-fold) · [Lookups](#how-do-i-update-a-dictionary)
- [Null](#how-do-i-handle-null-or-missing-values) · [Errors](#how-do-i-recover-from-an-error) · [JSON](#how-do-i-decode-external-data)
- [Records](#how-do-i-update-a-record) · [Enums](#how-do-i-model-an-enum-with-data) · [Generics](#how-do-i-write-a-generic-function) · [Interfaces](#how-do-i-define-an-interface) · [Privacy](#how-do-i-hide-an-implementation)
- [Dependency injection](#how-do-i-inject-a-dependency) · [State](#how-do-i-keep-mutable-state) · [Transactions](#how-do-i-roll-back-several-writes) · [Async](#how-do-i-run-async-work-concurrently) · [Tests](#how-do-i-test-a-rule)
- [Anti-patterns](#anti-patterns) · [Coming from TypeScript](#coming-from-typescript) · [Coming from Python](#coming-from-python)

## Habits to drop

If a line looks right because it would work in another language, check it here.

**String interpolation compiles and does nothing.** `"hi ${name}"` is ordinary text, so the result contains `${name}`. `cork check` warns about it. Write `"hi " <> name`.

| Write this | Not this |
| --- | --- |
| `x = n` inside `do … end` | `let x = n`, `const x = n` |
| A new name, such as `total = x + 1` | `x = x + 1`, `x += 1` |
| `f : Int -> Int` then `f(n) = n` | `fn f(n: Int) -> Int`, `def f(n):`, `function f(n)` |
| The value as the last expression | `return n` |
| `do … end` for several steps | `{ … }`, `;` |
| `if n > 0 then n else 0` | `if (n > 0) { n }`, `n > 0 ? n : 0`, a closing `end` |
| `a and (not a)`, `a or b` | `a && !a`, `a \|\| b` |
| `x -> x + 1` | `x => x + 1`, `\|x\| x + 1` |
| `xs \|> map(double)` or `map(xs, double)` | `xs.map(double)` |
| `match m do` with `Some(x) -> x` | `match m {` with `Some(x) => x,` |
| `each(xs, …)` or recursion | `for`, `while` |
| `at(xs, 0)`, which returns `Maybe` | `xs[0]` |
| `None`, `Some(x)` | `null`, `None()` |
| `Text`, `Maybe(a)`, `List(Int)` | `String`, `Option`, `List<Int>`, `List[Int]` |
| `"text"` | `'text'` |
| `a <> b` to join text | `a + b` |
| `text_length(s)` for Text | `length(s)` |
| `n // 2` for Int | `n / 2` |
| `fail Bad` | `throw Bad` |
| `{ r \| a: 1 }` | `{ ...r, a: 1 }` |
| `# comment` | `// comment` |

## How do I declare or change a variable?

Give a shared constant a signature. Name each intermediate result once in a `do` block. The last expression is the answer.

~~~crk
ordered : Int
ordered = 17

main : () -> Int
main() = do
  extra: Int = 1
  packed = ordered + extra
  packed // 6
end # => 3
~~~

There is no reassignment. Keeping `ordered` and `packed` distinct lets you inspect either value later. For a computed divisor such as a configurable `pack_size`, use `div(packed, pack_size)` and handle `None`. See [constants](syntax.md#constants-and-equations) and [local bindings](syntax.md#local-bindings-and-blocks).

## How do I choose between branches?

Use `if` for a Boolean question. Use `match` like a switch when the answer depends on the shape of the data.

~~~crk
shipping : Maybe(Int) -> Text
shipping(weight) = match weight do
  None -> "weigh first"
  Some(grams) -> if grams <= 100 then "letter" else "parcel"
end

test "include the boundary" do
  expect shipping(None) == "weigh first"
  expect shipping(Some(100)) == "letter"
  expect shipping(Some(101)) == "parcel"
end
~~~

Both forms return a value. Removing the `None` arm leaves an input uncovered and the checker points it out. There is no fall-through or `break`. See [control flow and patterns](syntax.md#control-flow-and-patterns).

## How do I return early?

Put a guard clause in its own equation when it matches a shape. For a computed condition, put the rest of the computation in the other branch. Cork has no `return` statement.

~~~crk
first_discount : List(Int) -> Maybe(Int)
first_discount([]) = None
first_discount([price, ..rest]) =
  if price < 10 then Some(price) else first_discount(rest)

test "stop at the first qualifying price" do
  expect first_discount([12, 8, 3]) == Some(8)
  expect first_discount([12]) == None
end
~~~

Only the selected branch runs, so `rest` is skipped after a hit. For this exact search, the library also offers `find(prices, price -> price < 10)`. Reserve [typed failure](syntax.md#declaring-and-raising-errors) for an error that should escape the function. See [equations](syntax.md#constants-and-equations).

## How do I build a string?

For the effect of interpolation, combine `Text` values with `<>`. Convert numbers with `show` or choose a fixed number of decimal places with `format_decimal`.

~~~python
def label(name, copies):
    return f"{name} × {copies}"
~~~

~~~crk
label : (Text, Int) -> Text
label(name, copies) = name <> " × " <> show(copies)

test "join complete labels" do
  labels = [label("Tea", 2), label("Cake", 1)]
  expect text_join(labels, with_separator: ", ") == "Tea × 2, Cake × 1"
  expect format_decimal(2.5d, places: 2) == "2.50"
end
~~~

Cork has no string interpolation. Keep `name` as text because `show(name)` would include quotation marks. See [text literals and escapes](syntax.md#text-bool-and-unit).

## How do I write a for or while loop?

For a counted loop, use `List.range(start, stop)`. The upper bound is exclusive. Use `each` when every step must perform an effect in sequence. For a while loop, pass the next state to a recursive call.

~~~crk
import List

halve_until_small : Int -> Int
halve_until_small(n) = if n <= 10 then n else halve_until_small(n // 2)

test "visit each index and stop at a threshold" do
  _ = each(List.range(0, 3), i -> Console.print(show(i)))
  expect snapshot(Console) == ["0", "1", "2"]
  expect halve_until_small(45) == 5
end
~~~

There are no statement loops. The recursive call is the final action of its branch. Each call above decreases a number greater than ten, so the base case is reachable. When building a list from successive states, `unfold` accepts a step returning `Some((item, next))` or `None`. See [conditionals](syntax.md#conditional-expressions) and [block parameters](syntax.md#block-parameters).

## How do I map, filter and fold?

Keep the collection first and read the pipeline from top to bottom. Start a fold with the answer for empty input.

~~~ts
const total = (xs: number[]) =>
  xs.filter(n => n > 0).map(n => n * 2).reduce((acc, n) => acc + n, 0)
~~~

~~~crk
total : List(Int) -> Int
total(xs) = xs
  |> filter(n -> n > 0)
  |> map(n -> n * 2)
  |> fold(0, (acc, n) -> acc + n)

test "ignore returns" do
  expect total([-1, 2, 4]) == 12
  expect total([]) == 0
end
~~~

`filter` keeps matches, `map` transforms each value and `fold` passes the accumulator first. Here `sum()` can replace the last stage. These callbacks are pure. Use `each` for effectful work. See [pipelines](syntax.md#pipelines) and [lambdas](syntax.md#lambdas).

## How do I update a dictionary?

An update callback sees `None` for a missing key and `Some(value)` for a present one. Return `Some` to write or `None` to remove.

~~~crk
import Dict

visit : (Dict.Dict(Text, Int), Text) -> Dict.Dict(Text, Int)
visit(counts, path) = Dict.update(counts, path, old -> Some(default_to(old, 0) + 1))

test "count a new path twice" do
  start: Dict.Dict(Text, Int) = Dict.empty()
  counts = fold(["/", "/docs", "/"], start, visit)
  expect Dict.get(counts, "/") == Some(2)
  expect Dict.get(start, "/") == None
end
~~~

A persistent dictionary preserves the original bindings for other callers. For just this counting task, `Dict.frequencies` does the whole fold. See [lists and dictionaries](syntax.md#lists-and-dictionaries).

## How do I handle null or missing values?

Use `Maybe(a)`. Map the next operation over a present value and choose a fallback where you know what absence means.

~~~crk
import Maybe

copies : List(Int) -> Int
copies(xs) = Maybe.fallback(first(xs), () -> 1)

test "zero is a real choice" do
  expect copies([]) == 1
  expect copies([0]) == 0
  expect map(first([3]), show) == Some("3")
end
~~~

Cork has no null literal or truthiness conversion. `default_to(first(xs), 1)` suffices for a constant. `Maybe.fallback` delays a computation until the input is absent. Use `match` if the branches do different work. See [optional values and results](syntax.md#optional-values-and-results).

## How do I recover from an error?

Return `Result` when a caller wants to keep or transform a problem as data. Declare `fails` when an error should skip the remaining work. Use `attempt` where you can make a recovery decision.

~~~crk
error UnknownCode(Text)

discount : Text -> Int fails UnknownCode
discount("SAVE") = 5
discount(code) = fail UnknownCode(code)

price : (Int, Text) -> Int
price(amount, code) = match attempt do
  discount(code)
end do
  Ok(saving) -> max(0, amount - saving)
  Err(UnknownCode(_)) -> amount
end

test "keep the ordinary price for an expired code" do
  expect price(10, "SAVE") == 5
  expect price(10, "OLD") == 10
  expect discount("OLD") fails UnknownCode("OLD")
end
~~~

The first `end` closes the attempt. The following `do` opens the match arms. Naming the recoverable error means a new failure needs an explicit decision. See [errors and recovery](syntax.md#errors-and-recovery).

## How do I decode external data?

Keep the input as text until you know its schema. Use `chain` to run a decoder only after parsing succeeds.

~~~crk
import Json

read_id : Text -> Result(Int, Json.Problem)
read_id(body) = chain(Json.parse(body), obj -> Json.decode_at(obj, [Json.Key("id")], Json.as_int))

test "keep large integers and the missing path" do
  expect read_id("{\"id\":9007199254740993}") == Ok(9007199254740993)
  expect read_id("{}") == Err(Json.Missing([Json.Key("id")]))
end
~~~

Parsing the ID into a JavaScript `number` first can lose digits. `Json.nullable` accepts explicit JSON null, while a missing key still has a path. See [results](syntax.md#optional-values-and-results) and the [order decoder](data.md).

## How do I update a record?

Declare the fields once. Write only the changes when copying a value.

~~~ts
type Task = { title: string, done: boolean }
const complete = (task: Task) => ({ ...task, done: true })
~~~

~~~crk
type Task = { title: Text, done: Bool }

complete : Task -> Task
complete(task) = { task | done: true }

test "preserve the title and the original task" do
  draft: Task = { title: "Read", done: false }
  expect complete(draft) == { title: "Read", done: true }
  expect not draft.done
end
~~~

The update preserves the record type. To update a nested value, first bind the inner record to a name, update it, then replace that field on the outer record. See [records](syntax.md#records).

## How do I model an enum with data?

Make each legal state a constructor. Put the tracking code only on the state that requires it.

~~~crk
type Delivery do
  Queued
  Sent(Text)
  Collected
end

status : Delivery -> Text
status(Queued) = "waiting"
status(Sent(code)) = "track " <> code
status(Collected) = "picked up"

main : () -> Text
main() = status(Sent("AB1")) # => "track AB1"
~~~

There is no way to construct `Sent` without a code. Adding a state forces a review of every exhaustive split with no catch-all. See [variants](syntax.md#variants-and-constructors).

## How do I write a generic function?

Repeat a lowercase type variable where the same type is required. Ask for the smallest operation set the body uses.

~~~crk
matching : (List(a), a) -> List(a) given Eq(a)
matching(xs, target) = filter(xs, x -> x == target)

test "one definition, two element types" do
  expect matching([2, 1, 2], 2) == [2, 2]
  expect matching(["a", "b"], "b") == ["b"]
end
~~~

Each call picks its own `a`. The list and the target must agree at that call. `Eq(a)` supplies equality without requiring an ordering. See [type variables and constraints](syntax.md#type-variables-and-constraints).

## How do I define an interface?

Use an interface for a pure operation whose implementation follows the type. For example, render a distance with its unit and let the caller decide where to print it.

~~~crk
type Distance do
  Metres(Int)
end

interface Label(a) do
  label : a -> Text
end

implement Label(Distance) do
  label(Metres(n)) = show(n) <> " m"
end

labels : List(a) -> List(Text) given Label(a)
labels(items) = map(items, label)

test "include units" do
  expect labels([Metres(5)]) == ["5 m"]
end
~~~

The compiler resolves `Label(Distance)` from the elements. When you need to choose an implementation at runtime or perform I/O, [supply a service](#how-do-i-inject-a-dependency). See [interfaces and implementations](syntax.md#interfaces-and-implementations).

## How do I hide an implementation?

Export a small set of operations. Here the parent can ask for a normalized title but only the nested module decides how to trim it.

~~~crk
module Titles export (display)
  module Internal export (normalize)
    import Text

    normalize : Text -> Text
    normalize(raw) = Text.trim(raw)
  end

  display : Text -> Text
  display(raw) = do
    title = Internal.normalize(raw)
    if title == "" then "Untitled" else title
  end

  test "public rule" do
    expect display("  ") == "Untitled"
    expect display("  Read ") == "Read"
  end
end
~~~

Save as `Titles.crk`. A separate caller can `import Titles` and call `Titles.display`. Leaving `Internal` out of the parent exports keeps the helper private. If clients need to pass a validated value around, expose an [opaque type](syntax.md#opaque-types) and its checked constructor. See [modules and visibility](syntax.md#modules-and-visibility).

## How do I inject a dependency?

Write the consumer against a service. Pick the provider at the edge, such as a test header or a `with` expression.

~~~crk
service Rates do
  postage : () -> Int
end

due : Int -> Int needs Rates
due(subtotal) = subtotal + Rates.postage()

provider local : Rates do
  postage() = 0
end

provider standard : Rates do
  postage() = 5
end

test "local pickup" with Rates = local do
  expect due(20) == 20
end

test "standard shipping" with Rates = standard do
  expect due(20) == 25
end
~~~

The signature shows what a caller must supply. The same function can run against either provider without changing a global setting. See [service declarations and supply](syntax.md#services-providers-and-supply).

## How do I keep mutable state?

Pass a new value through a fold for a single computation. When several calls must share state, give the service provider a cell and keep the supply alive for the whole operation.

~~~crk
service Tickets do
  next : () -> Int
end

provider counter : Tickets do
  state : Int = 0
  next() = do
    n = state.get() + 1
    state.put(n)
    n
  end
end

test "one sequence per supply" with Tickets = counter do
  expect Tickets.next() == 1
  expect Tickets.next() == 2
  expect snapshot(Tickets) == 2
end

test "a fresh supply" with Tickets = counter do
  expect Tickets.next() == 1
end
~~~

Only provider methods can call `state.get()` and `state.put(…)`. A test can inspect the current value with `snapshot(Tickets)`. Keep a read and its dependent write together without a wait. Otherwise two children can read the same old value. See [provider state](syntax.md#provider-state-and-contracts).

## How do I roll back several writes?

Declare the exact tables that must change together. Let a typed failure escape the transaction and handle it outside.

~~~crk
owns table titles : Text
owns table ready : Bool
transaction create(titles, ready)

error BlankTitle

add : (Int, Text) -> Unit needs Database fails BlankTitle
add(id, title) = transaction create do
  titles.write(id, title)
  ready.write(id, false)
  if trim(title) == "" then fail BlankTitle else ()
end

test "both writes roll back" do
  expect add(7, " ") fails BlankTitle
  expect titles.read(7) == None
  expect ready.read(7) == None
end
~~~

This deliberately validates late to demonstrate rollback. In ordinary code, check the title before writing. Catching the failure inside and returning normally would commit. See [owned tables](syntax.md#owned-tables) and the [read-only view example](services.md#give-one-module-permission-to-write).

## How do I run async work concurrently?

A call waits for its result where written. There is no separate `await`. Use `concurrent_limit` to bound the number of active operations while preserving input order.

~~~crk
finish : Int -> Int needs Clock
finish(ms) = do
  Clock.wait(milliseconds(ms))
  ms
end

test "start the third job when a slot opens" do
  results = concurrent_limit([5, 2, 1], limit: 2, finish)
  expect results == [5, 2, 1]
  expect Clock.now() == 5
  expect pending_children() == 0
end
~~~

The two-millisecond job frees a slot for the one-millisecond job. Both finish before the five-millisecond job. With `each` the elapsed time would be eight milliseconds. Use `parallel` for a fixed set of branches or `race` for the first success. Cancellation waits for children to stop. See [time and concurrency](syntax.md#time-and-concurrency).

## How do I test a rule?

Pair a concrete answer with a property over generated inputs. Choose an example that would catch a plausible mistake the property misses.

~~~crk
cap : Int -> Int
cap(n) = clamp(n, low: 0, high: 100)

test "leave a valid percentage alone" do
  expect cap(73) == 73
  expect cap(101) == 100
end

law "within bounds" for n: Int do
  expect 0 <= cap(n) and cap(n) <= 100
end
~~~

A function that always returns zero would satisfy this law. The example rules it out. Run `cork verify FILE --fresh` and distinguish sampled evidence from exhaustive checks. See [tests and laws](syntax.md#tests-and-laws).

## Anti-patterns

### Using a sentinel for absence

Both forms compile. The first turns an empty list and a real zero into the same answer. Keep `Maybe` until a caller can choose a default.

~~~crk
or_zero : List(Int) -> Int
or_zero(xs) = default_to(first(xs), 0)

test "preserve the distinction" do
  expect or_zero([]) == or_zero([0])
  expect first([]) != first([0])
end
~~~

Use [optional values](syntax.md#optional-values-and-results) whenever the fallback is also valid data.

### Discarding a useful result

`_ =` is useful when only effects matter. On a parser it can silently erase the entire validation decision.

~~~crk
accepts_anything : Text -> Bool
accepts_anything(raw) = do
  _ = parse_int(raw)
  true
end

accepts_integer : Text -> Bool
accepts_integer(raw) = is_some(parse_int(raw))

test "invalid input changes the answer" do
  expect accepts_anything("oops")
  expect not accepts_integer("oops")
end
~~~

If you also need the number, [match](syntax.md#matching-and-coverage) once on the parse result.

### Hiding distinct states behind a wildcard

A catch-all is appropriate when every remaining case really shares a rule. Naming each state makes the checker flag a new case that needs a decision.

~~~crk
type Review do
  Waiting
  Approved
  Rejected
end

brief : Review -> Text
brief(Approved) = "yes"
brief(_) = "no"

message : Review -> Text
message(Approved) = "yes"
message(Waiting) = "pending"
message(Rejected) = "no"

test "waiting is still open" do
  expect brief(Waiting) == brief(Rejected)
  expect message(Waiting) != message(Rejected)
end
~~~

See [pattern coverage](syntax.md#matching-and-coverage).

## Coming from TypeScript

| If you reach for | Try this in Cork |
| --- | --- |
| `const`, `let` and reassignment | [Bind each intermediate value once](#how-do-i-declare-or-change-a-variable) |
| `number`, `bigint` | [Choose Float, Decimal or Int](syntax.md#numbers-and-division). Cork returns Int as `bigint` and also accepts safe integer `number` inputs. |
| `x?.name ?? "guest"` | [Map a Maybe and choose a fallback](#how-do-i-handle-null-or-missing-values) |
| Object spread, `Readonly<T>` | [Record update](#how-do-i-update-a-record) |
| Discriminated union and `switch` | [Variants and exhaustive equations](#how-do-i-model-an-enum-with-data) |
| `<T>`, interface methods | [Type variables](#how-do-i-write-a-generic-function) and [pure operations](#how-do-i-define-an-interface) |
| Injected client object | [Service and provider](#how-do-i-inject-a-dependency) |
| `throw`, `try/catch`, `finally` | [Typed failures and attempt](#how-do-i-recover-from-an-error), [ensure](syntax.md#cleanup-and-acquisition) |
| `Promise.all`, `Promise.any` | [Parallel or race](syntax.md#branches-and-traversal). Check cancellation and failure selection. |
| `import` from a JS package | [Foreign declaration](syntax.md#foreign-functions) for a named export |

## Coming from Python

| If you reach for | Try this in Cork |
| --- | --- |
| Indented suite, `return` | [Block and final expression](syntax.md#local-bindings-and-blocks) |
| `if x:` for a list | [Explicit Bool](syntax.md#conditional-expressions) such as `if is_empty(xs) then … else …` |
| `for i in range(n)`, `while` | [Range and traversal or recursion](#how-do-i-write-a-for-or-while-loop) |
| List comprehension, `sum` | [Filter, map and fold](#how-do-i-map-filter-and-fold) |
| `dict.get`, `None` | [Dict.get](#how-do-i-update-a-dictionary) returns [Maybe](#how-do-i-handle-null-or-missing-values) |
| `dataclass`, `replace` | [Record and update](#how-do-i-update-a-record) |
| `match` with a guard | [Match a pattern, then branch inside the arm](syntax.md#matching-and-coverage) |
| f-string | [Concatenation and explicit conversion](#how-do-i-build-a-string) |
| `try/except`, context manager | [Attempt](syntax.md#attempt-and-error-unions) and [acquiring ensure](syntax.md#cleanup-and-acquisition) |
| `asyncio.gather` | [Concurrent traversal](#how-do-i-run-async-work-concurrently) with joined children |
