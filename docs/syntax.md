# Cork syntax reference

Look up a form here or start with [How do I write this in Cork?](idioms.md) for worked choices. Each example is a separate `.crk` file. A `# =>` comment gives the expected result of `main` or the illustrated host call. Use `cork verify` for tests and laws.

- [Source, names and layout](#source-and-layout) · [Reserved words](#reserved-words)
- [Literals and operators](#literals-and-operators) · [Precedence](#operator-precedence)
- [Definitions and calls](#definitions-and-calls) · [Blocks](#local-bindings-and-blocks) · [Lambdas](#lambdas) · [Pipelines](#pipelines)
- [Types and data](#types-and-data) · [Collections](#lists-and-dictionaries) · [Records](#records) · [Variants](#variants-and-constructors) · [Opaque types](#opaque-types)
- [Control flow and patterns](#control-flow-and-patterns) · [Failures](#errors-and-recovery)
- [Generics and interfaces](#generics-and-interfaces) · [Modules](#modules-and-visibility)
- [Services and state](#services-and-state) · [Tables](#owned-tables) · [Time and concurrency](#time-and-concurrency)
- [Tests and laws](#tests-and-laws) · [JavaScript](#foreign-functions) · [Typed holes](#typed-holes)

In the inline shapes, `T` is a type, `p` a pattern, `e` an expression and `…` stands for more source. Each line in a block is a separate step unless continued. See the [full grammar](../lang/SPEC.md#23-grammar).

## Source and layout

### Names and lines

`letter (letter | digit | _)*` · `# comment` · [Tokens and layout](../lang/SPEC.md#22-tokens-and-layout)

Use UTF-8 with LF or CRLF. Names are case-sensitive and use ASCII letters and digits. Start values, functions, providers, fields and type variables with lowercase letters. Start modules, types, constructors, errors, services and interfaces with uppercase letters. A lone `_` discards a value.

~~~crk
# Continue after an operator.
batch_2 : Int
batch_2 = 20 +
  22

main : () -> Int
main() = batch_2 # => 42
~~~

A newline after a complete step separates it from the next one. Extra blank lines add no steps. Indentation does not affect grouping. There are no semicolons. Use two spaces per level with `cork format FILE`.

- Continue inside `()`, `[]` and `{}`. An inner `do` block gets its own line boundaries.
- Break after `=`, `->`, a comma or an infix operator. A leading minus can start a new expression.
- You can also break before `|>`, `then`, `else`, `given`, `needs`, `fails`, `cleanup` or `end`. A closer finishes the last item.

### Reserved words

[Lexical rules](../lang/SPEC.md#22-tokens-and-layout) allow these words as record fields, for example `item.type`.

`and` `attempt` `attempts` `cleanup` `contract` `do` `else` `end` `ensure` `error` `expect`
`export` `fail` `fails` `false` `for` `foreign` `given` `if` `implement` `import` `integration`
`interface` `law` `match` `module` `needs` `not` `opaque` `or` `parallel` `provider` `race`
`retry` `service` `state` `succeeds` `test` `then` `true` `type` `when` `with`

### Contextual names

`uses Module` · `owns table name` · `publishes view name from tableName` · [Table declarations](../lang/DECISIONS.md#58-keep-table-authority-in-the-declaring-module)

`uses`, `owns`, `table`, `publishes`, `view`, `from`, `migration` and `transaction` have special meanings in specific forms. So does `delay` in a retry. Elsewhere they can name ordinary values.

~~~crk
transaction : Int -> Int
transaction(n) = n + 1

main : () -> Int
main() = transaction(4) # => 5
~~~

## Literals and operators

### Numbers and division

`digits` · `digits "." digits` · either form followed by `d` · [Numbers](../lang/SPEC.md#33-numbers)

| Type | Examples | Arithmetic |
| --- | --- | --- |
| `Int` | `0`, `-23`, `9007199254740993` | Arbitrary precision. `//` floors, `%` gives a remainder with the divisor's sign or zero. |
| `Float` | `0.5`, `-2.0` | IEEE binary64. `/` can give infinity or NaN. NaNs compare equal to one another in Cork. |
| `Decimal` | `2d`, `0.125d` | Fixed point with six fractional places. Extra places are rejected. Multiplication and `decimal_div` round ties to even. |

Minus is a prefix operator. Write digits on both sides of a point. Use matching types for `+`, `-` and `*`, with explicit conversions such as `to_decimal` or `to_float`. Integer operator divisors must be nonzero literals, optionally negative.

~~~crk
test "exact and partial arithmetic" do
  expect -7 // 3 == -3
  expect -7 % 3 == 2
  expect div(7, 1 - 1) == None
  expect mod(7, -3) == Some(-2)
  expect 3.0 / 2.0 == 1.5
  expect 0.1d + 0.2d == 0.3d
  expect decimal_div(1d, 3d) == Some(0.333333d)
end
~~~

### Text, Bool and Unit

`"text"` · `true` · `false` · `()` · [Literals](../lang/SPEC.md#22-tokens-and-layout)

Text uses double quotes. Escapes are `\n`, `\r`, `\t`, `\"`, `\\`, `\#` and `\u{hex}` for one Unicode scalar in one to six hex digits. Use `\#{` for literal `#{`. Unescaped `#{` is rejected. [Build strings](idioms.md#how-do-i-build-a-string) with `<>` and `show`.

~~~crk
test "one scalar, two spellings" do
  expect "\u{1F34E}" == "🍎"
  expect "\#{x}" == "#" <> "{x}"
  expect not false and true
  expect () == ()
end
~~~

`Bool` has two values. `Unit` has one, `()`, often returned by a call whose purpose is an effect.

### Operator precedence

Tightest first. Operators on one row share precedence. [Expression grammar](../lang/SPEC.md#23-grammar)

| Operators | Association | Meaning |
| --- | --- | --- |
| `.` `()` | Left | Field selection and calls |
| `-` | Prefix | Numeric negation |
| `*` `//` `/` `%` | Left | Multiply, floor divide, float divide, remainder |
| `+` `-` `<>` | Left | Add, subtract, combine via Semigroup |
| `==` `!=` `<` `<=` `>` `>=` | No chaining | Equality and inequality (see below), ordering via Ord |
| `not` | Prefix, group repetitions | Boolean negation |
| `and` | Left | Skip the right operand if the left is false |
| `or` | Left | Skip the right operand if the left is true |
| `\|>` | Left | Pass the result as argument one |

In ordinary expressions and tests, `==` and `!=` require `Eq`. In a [law](../lang/SPEC.md#82-checking-laws), the verifier tries an explicit `Eq` implementation first, then `Observe`. An opaque type without `Eq` can therefore supply `same` through `Observe` for law comparisons. For transparent data with neither implementation, the verifier compares corresponding parts recursively.

~~~crk
test "read comparisons before not" do
  expect not 2 + 3 * 4 == 20
  expect not (not true)
  expect 9 - 3 - 1 == 5
  expect 0 < 2 and 2 < 5
end
~~~

Parenthesize a lambda, `if` or `fail` used as an operand, receiver, callee or pipe input. Their bodies, final branches and failure operands extend to the next enclosing delimiter. Group `not` inside a comparison or another negation.

## Definitions and calls

### Constants and equations

`name : T` then `name = e` · `name : (T, U) -> V` then `name(p, q) = e`

Put one signature immediately before all equations for a name. Constants have pure initializers and no parameter parentheses. Functions can be mutually recursive.

The checker rejects [constant initialization cycles](../lang/SPEC.md#31-checking-a-definition). It follows references through other constants, ordinary functions, imported modules, interface implementations and providers. For example, if `x = read(true)` selects `Read(Bool)` and its `read` equation reads `x`, both `check` and `build` report `x -> read -> x`. A separate implementation for `Int` can read `x` without creating this cycle.

Passing a `given` constraint to a helper introduces a dependency only if the helper uses it to reach a constant. The checker follows inherited operations and field generators too. For example, generating a transparent box can call a custom generator for the value inside it.

Recursion that wraps its type arguments at every call has no last call to check. The checker follows thousands of these calls, then accepts the program if it has found no cycle.

A `with` evaluates each supplied provider’s state initializer even if the body calls no methods. A service call follows the selected method with the dependencies bound when its provider was installed.

~~~crk
minimum_fee : Int
minimum_fee = 3

fee : (Bool, Int) -> Int
fee(true, _) = 0
fee(false, n) = max(minimum_fee, n)

main : () -> Int
main() = fee(false, 2) # => 3
~~~

`cork run FILE` calls a zero-argument `main()` with a printable result. Export it in a named module. A file containing only declarations and tests needs no `main`.

### Local bindings and blocks

`do … end` · `name: T = e` · `p = e` · `_ = e` · [Evaluation](../lang/SPEC.md#61-evaluation-and-failure)

The last expression gives the block its value. Earlier expressions must return `Unit` unless bound or explicitly discarded. A binding pattern must always match. Only a named local takes an annotation.

~~~crk
main : () -> Int
main() = do
  pair: (Int, Int) = (4, 9)
  (width, height) = pair
  _ = width + height
  width * height
end # => 36
~~~

Bindings are immutable. A local has one inferred or annotated type. Choose fresh names distinct from enclosing bindings, local declarations and explicitly listed imports. [See the variable idiom](idioms.md#how-do-i-declare-or-change-a-variable).

### Parameters and labels

`f(e, label: e)` · `f()` · [Labels](../lang/SPEC.md#23-grammar)

Evaluate the callee and arguments once in source order. A direct call must use exactly the declared labels in order. Equation patterns are positional. Labels disappear when passing the function as a value.

~~~crk
scale : (Int, by: Int) -> Int
scale(n, factor) = n * factor

test "labels at direct calls" do
  multiply = scale
  expect scale(6, by: 7) == multiply(6, 7)
end
~~~

### Lambdas

`x -> e` · `(x, y) -> e` · `() -> e` · [Functions and blocks](../lang/SPEC.md#61-evaluation-and-failure)

Parameters are names or `_`. A lambda captures its surroundings. Ordinary arrows describe pure functions. Use a [block parameter](#block-parameters) for work that needs services or can fail.

~~~crk
offset : Int -> Int -> Int
offset(n) = x -> x + n

main : () -> Int
main() = fold([1, 2], 0, (total, x) -> total + offset(10)(x)) # => 23
~~~

### Pipelines

`input |> name(args) |> Module.next()` · [Pipeline grammar](../lang/SPEC.md#23-grammar)

Each stage calls a named function or constructor. Cork inserts the previous value once as the first, unlabelled argument. Keep the parentheses even when there are no other arguments. Group the pipeline to operate on its result.

~~~crk
test "pass the collection first" do
  pieces = "a,b"
    |> split(on: ",")
    |> map(text_upper)
  expect (pieces |> first()) == Some("A")
end
~~~

## Types and data

### Type annotations and pairs

`T` · `Module.T(a)` · `(A, B)` · `A -> B -> C` · [Type grammar](../lang/SPEC.md#23-grammar)

| Type | Read it as |
| --- | --- |
| `Int`, `Float`, `Decimal`, `Text`, `Bool`, `Unit` | [Scalar values and Unit](#literals-and-operators) |
| `Duration`, `Exit` | [Time interval and cleanup status](#time-and-concurrency) |
| `(A, B)` or `Pair(A, B)` | Exactly two components. Nest pairs or use a record for more. |
| `List(a)`, `Maybe(a)`, `Result(a, e)` | One element type, optional value, success or error |
| `Errors(A, B)` | A set of concrete [error alternatives](#errors-and-recovery) |
| `() -> T`, `Unit -> T` | Zero arguments, one Unit argument |
| `(A, B) -> C`, `((A, B)) -> C` | Two arguments, one pair argument |
| `A -> B -> C` | One argument returning a function. Arrows group to the right. |

~~~crk
swap : ((a, b)) -> (b, a)
swap((x, y)) = (y, x)

main : () -> Pair(Text, Int)
main() = swap((3, "apples")) # => ("apples", 3)
~~~

### Lists and dictionaries

`[]` · `[e, e]` · `[e, ..tail]` · `Dict.Dict(k, v)` · [Library](../lang/SPEC.md#5-library-reference) · [Bundled modules](../lang/DECISIONS.md#23-ship-a-searchable-library-of-ordinary-modules)

A list has one element type. An optional tail follows at least one element and supplies the remaining list. Give an empty list a type when context cannot. Dictionaries and sets use [library functions](../lang/stdlib/README.md) with ordered keys.

~~~crk
import Dict
import Set

test "extend without replacing the input" do
  rest: List(Int) = [2, 3]
  expect [1, ..rest] == [1, 2, 3]
  counts: Dict.Dict(Text, Int) = Dict.empty()
  more = Dict.insert(counts, "tea", 2)
  expect Dict.get(counts, "tea") == None
  expect Dict.get(more, "tea") == Some(2)
  expect Set.to_list(Set.from_list([2, 1, 2])) == [1, 2]
end
~~~

### Records

`type Name = { field: T, … }` · `{ field: e, … }` · `base.field` · `{ base | field: e }` · [Record rules](../lang/SPEC.md#31-checking-a-definition)

A declaration introduces a distinct type. Construction and patterns name every field once. Cork uses the expected type or a unique visible match for the fields. An update takes a simple variable name and returns a fresh record of the same type.

~~~crk
type Job = { type: Text, copies: Int }

test "replace just the count" do
  draft: Job = { type: "poster", copies: 1 }
  batch = { draft | copies: 50 }
  expect batch.type == "poster"
  expect draft.copies == 1
end
~~~

### Variants and constructors

`type Name(a) do … end` · `Tag` · `Tag(e, …)` · [Data declarations](../lang/SPEC.md#23-grammar)

A closed union lists one constructor per line. Each constructor takes positional arguments or stands alone without parentheses. Recursive references are allowed. A single constructor can distinguish otherwise identical data. There is no general type alias declaration such as `type Id = Int`.

~~~crk
type Tree(a) do
  Leaf(a)
  Fork(Tree(a), Tree(a))
end

size : Tree(a) -> Int
size(Leaf(_)) = 1
size(Fork(a, b)) = size(a) + size(b)

main : () -> Int
main() = size(Fork(Leaf("a"), Leaf("b"))) # => 2
~~~

### Optional values and results

`None` · `Some(e)` · `Ok(e)` · `Err(e)` · [Standard interfaces](../lang/SPEC.md#42-standard-interfaces)

`Maybe(a)` describes absence. `Result(a, e)` carries either a success of type `a` or a problem of type `e`. Both are values. An `Err` does not skip the next step. Annotate an otherwise unknown slot.

~~~crk
test "map over successes" do
  absent: Maybe(Int) = None
  bad: Result(Int, Text) = Err("missing")
  good: Result(Int, Text) = Ok(2)
  expect map(absent, abs) == None
  expect map(bad, abs) == bad
  expect map(good, x -> x + 1) == Ok(3)
end
~~~

### Opaque types

`opaque type Name = { … }` · `opaque type Name do … end` · [Representation and visibility](../lang/SPEC.md#32-source-modules)

A bare export hides the representation. `opaque` also forbids exporting it with `(..)` and disables automatic implementations such as `Eq` and `Show`. Expose functions for construction and observation.

~~~crk
module Seats export (Seat, make, number)

opaque type Seat do
  Seat(Int)
end

make : Int -> Maybe(Seat)
make(n) = if n > 0 then Some(Seat(n)) else None

number : Seat -> Int
number(Seat(n)) = n

test "observe only valid seats" do
  expect map(make(0), number) == None
  expect map(make(2), number) == Some(2)
end
~~~

## Control flow and patterns

### Conditional expressions

`if condition then e else e` · [Expressions](../lang/SPEC.md#23-grammar)

The condition must be `Bool`. Once it produces a value, only the selected branch runs. Both branches must agree on their result type. There is no closing `end` for `if`. Use another `if` after `else` or a `do` block for multiple steps.

~~~crk
sign : Int -> Int
sign(n) = if n < 0 then -1 else if n == 0 then 0 else 1

main : () -> Int
main() = sign(-7) # => -1
~~~

### Matching and coverage

`match e do … end` · `p -> e` · [Patterns](../lang/SPEC.md#31-checking-a-definition)

Match arms and function equations try patterns from top to bottom. Cover every possibility and leave each arm at least one reachable input. A name binds a fresh value. `_` accepts anything and binds nothing.

| Pattern | Matches |
| --- | --- |
| `()`, `true`, `false`, `-1`, `"yes"` | Unit, booleans, integer or text literals. Compare Float and Decimal in expressions. |
| `(key, value)`, `{ id: n, name: _ }` | A pair or a visible record with all fields |
| `[]`, `[x]`, `[x, y, ..rest]` | Empty, exactly one, at least two |
| `None`, `Some((x, _))`, `Err(Missing(id))` | A constructor and any nested patterns |

~~~crk
describe : List(Int) -> Text
describe(xs) = match xs do
  [] -> "empty"
  [0] -> "zero alone"
  [n, .._] -> if n < 0 then "negative first" else "other"
end

test "first match wins" do
  expect describe([0]) == "zero alone"
  expect describe([0, 1]) == "other"
end
~~~

There are no arm guards. Use `if` inside an arm. `when` filters [law inputs](#tests-and-laws). Use [recursion or traversal](idioms.md#how-do-i-write-a-for-or-while-loop) for repetition and [branch results](idioms.md#how-do-i-return-early) for an early answer.

## Errors and recovery

### Declaring and raising errors

`error Name` · `error Name(T, …)` · `f : A -> B needs S fails E, F` · `fail e` · [Evaluation and failure](../lang/SPEC.md#61-evaluation-and-failure)

Use concrete comparable data for payloads. `fail` skips the rest of the computation up to a matching failure boundary. Write constraints and effects in order, `given` then `needs` then `fails`. Each effect clause bounds what can escape from any branch, including argument evaluation. Omit a clause for an empty set.

~~~crk
error InvalidCount(Int)

check_count : Int -> Int fails InvalidCount
check_count(n) = if n < 1 then fail InvalidCount(n) else n

test "report the rejected input" do
  expect check_count(0) fails InvalidCount(0)
  expect check_count(1) succeeds
end
~~~

### Attempt and error unions

`attempt do … end` · `Result(T, Errors(E, F))` · [Error boundaries](../lang/SPEC.md#61-evaluation-and-failure)

An attempt requires at least one locally catchable failure and returns `Ok(value)` or `Err(problem)`. Service needs remain. Defects and cancellation bypass this handler. Error unions ignore order and duplicates. A direct union can widen to a superset. An existing list or result containing it cannot.

~~~crk
error Missing
error Invalid(Int)

read : Int -> Int fails Missing, Invalid
read(0) = fail Missing
read(n) = if n < 0 then fail Invalid(n) else n

recover : Int -> Int fails Invalid
recover(n) = do
  result: Result(Int, Errors(Missing, Invalid)) = attempt do
    read(n)
  end
  match result do
    Ok(value) -> value
    Err(Missing) -> 0
    Err(problem) -> fail problem
  end
end

test "only missing becomes zero" do
  expect recover(0) == 0
  expect recover(-1) fails Invalid(-1)
end
~~~

After the `Missing` arm, `problem` can only be `Invalid`. Matching just `Invalid(-1)` would leave other payloads possible.

## Generics and interfaces

### Type variables and constraints

`f : a -> a` · `given Eq(a), Ord(b)` · `given Functor(f)` · [Interface selection](../lang/SPEC.md#41-selection)

A lowercase type variable takes one consistent type per call. `given` states the operations required for that type. A variable in `f(a)` stands for a type constructor with one open slot. Only the first slot can stay open, as in `Result(_, Text)` in a constraint.

~~~crk
double_all : f(Int) -> f(Int) given Functor(f)
double_all(xs) = map(xs, n -> n * 2)

test "change the container" do
  expect double_all([2]) == [4]
  expect double_all(Some(2)) == Some(4)
end
~~~

### Interfaces and implementations

`interface I(a) given Parent(a) do … end` · `implement I(T) do … end` · [Selection rules](../lang/SPEC.md#41-selection)

An interface has one parameter, optional parents, pure operation signatures and optional laws. Implement in the module defining the interface or the outer type. Supply the parents and give equations for each operation. The checker selects by type.

~~~crk
interface Reset(a) given Eq(a) do
  reset : a -> a
  law "reset twice" for x: a do
    expect reset(reset(x)) == reset(x)
  end
end

implement Reset(Bool) do
  reset(_) = false
end

test "clear a flag" do
  expect reset(true) == false
end
~~~

A generic implementation can require operations on its parameters, as in `implement Reset(Box(a)) given Eq(a)`. An interface with only inherited operations and laws can have an empty implementation body. See [Box](../lang/SAMPLES.md#7-first-program-demonstrating-the-central-algebra--a-user-defined-monad) and [interfaces for tools](../lang/SPEC.md#43-interfaces-for-tools).

## Modules and visibility

### Headers and nested modules

`module Name export (entries)` · `module Child export (entries) … end` · [Source modules](../lang/SPEC.md#32-source-modules)

Save a named module as `Name.crk` with matching case. The outer `end` is optional. Inner modules live in the same file and require `end`. A headerless file acts as private `Main`. An empty `export ()` exposes nothing.

~~~crk
module Kitchen export (Menu, main)
  module Menu export (Dish(..), special)
    type Dish = { name: Text }

    special : () -> Dish
    special() = { name: "Soup" }
  end

  main : () -> Text
  main() = Menu.special().name # => "Soup"
end
~~~

- A lowercase entry exposes a value such as a function or provider. `T` exports a type name. `T(..)` includes its constructors or record fields. Services carry their methods, interfaces their operations and errors their constructors. Public signatures must respect visibility.
- Listing `Menu` re-exports the child as `Kitchen.Menu`. Children and siblings use short qualifiers. Re-exporting a public sibling creates a dependency. A private ancestor hides its descendants from outside. A child has [no implicit access to parent internals](../lang/DECISIONS.md#59-require-exports-for-access-to-an-enclosing-module).
- A type and a nested module cannot share a name. Keep module and service qualifiers distinct. A flat qualified import can coexist with a local type of the same name. [Name resolution](../lang/DECISIONS.md#53-share-type-and-module-names-in-m1)

### Imports and qualified names

`import A.B` · `import A (name, T(..))` · `uses A, B.C` · [Module rules](../lang/SPEC.md#32-source-modules)

Put dependencies before other declarations. An import permits qualified access to exports. A nonempty list also brings entries into scope by short name. For the file above, `import Kitchen (Menu)` permits `Menu.special()`. There is no import alias clause.

~~~crk
import Text (words)

main : () -> Int
main() = Prelude.length(words(Text.trim(" warm soup "))) # => 2
~~~

`Prelude` is implicit and reserved as a module name. A chosen local name can hide a prelude operation. Its qualified spelling still works. Imports search beside the file first, then explicit paths, project paths and the bundled library.

### Declared dependencies

`uses Module, Module.Child` · [Dependency checks](../lang/SPEC.md#32-source-modules)

`uses` makes qualified names available directly. If present, it must cover every explicit import in the module, and imports cannot use lists. Privacy and dependency cycle checks apply to both forms.

~~~crk
module Words export (main)
uses Text, List

main : () -> List((Int, Text))
main() = List.indexed(Text.words("hot tea")) # => [(0, "hot"), (1, "tea")]
~~~

## Services and state

### Services, providers and supply

`service S do … end` · `provider p : S needs D do … end` · `with S = p, D = q do … end` · [Providers](../lang/SPEC.md#62-providers)

A service declares method signatures with implicit need for that service and optional `fails`. A provider implements every method and can need other services. The checker rejects direct calls to the provider's own service inside its methods. A helper can still call that service under a different supply.

A `with` expression resolves its bindings together. Dependency cycles, duplicate bindings and shadowing a supply from an enclosing block are errors.

~~~crk
service Stamp do
  time : () -> Int
end

provider current : Stamp needs Clock do
  time() = Clock.now()
end

read_stamp : () -> Int needs Stamp
read_stamp() = Stamp.time()

test "the provider needs the clock" do
  Clock.wait(milliseconds(3))
  expect with Stamp = current do
    read_stamp()
  end == 3
end
~~~

Supplying `Stamp` here leaves `Clock`. Any declared method failures also remain. Use [dependency injection](idioms.md#how-do-i-inject-a-dependency) to switch implementations at a caller.

### Provider state and contracts

`state : T = e` · `state.get()` · `state.put(e)` · `contract S with S = p` · [Service contracts](../lang/SPEC.md#63-service-contracts)

Put a pure initializer before the provider's equations. Each supply creates a fresh cell shared by its children. The methods can read the value and replace it. A wait between a read and a write lets another task intervene.

~~~crk
service Flag do
  set : Bool -> Unit
  get : () -> Bool

  law "read after writing" for b: Bool do
    Flag.set(b)
    expect Flag.get() == b
  end
end

provider memory : Flag do
  state : Bool = false
  set(b) = state.put(b)
  get() = state.get()
end

contract Flag with Flag = memory

test "inspect the cell" with Flag = memory do
  expect snapshot(Flag) == false
  Flag.set(true)
  expect snapshot(Flag) == true
end
~~~

A contract runs service laws against a supply, fresh for each input. `snapshot(S)` in a test observes the supplied state at that instant. `snapshot(Console)` returns the lines printed so far.

### Block parameters

`(do A -> B) -> T` · `each(xs, x -> e)` · [Passing work](../lang/SPEC.md#61-evaluation-and-failure)

A `do` parameter accepts a lambda or named function with caller-owned effects. Invoke it or forward it directly to another block parameter. It cannot be stored, returned or captured in a pure callback. Only ordinary functions can declare these parameters.

~~~crk
invoke : (do () -> Int) -> Int
invoke(work) = work()

error Busy

fetch : () -> Int fails Busy
fetch() = fail Busy

test "the caller handles the block failure" do
  expect invoke(fetch) fails Busy
  _ = each(["one", "two"], Console.print)
  expect snapshot(Console) == ["one", "two"]
end
~~~

The caller accounts for the block even if it never runs. The block keeps the caller's providers. Escaping block failures pass through an `attempt` inside the callee. See [Sample 9](../lang/SAMPLES.md#9-which-attempt-catches-a).

## Owned tables

### Tables, views and transactions

`owns table name : T` · `owns table name : T fails WriteConflict` · `publishes view public_name from name` · `transaction action(name, …)` · `transaction action do … end` · [Owned tables](../lang/SPEC.md#64-owned-tables)

Keys are `Int`. Values are `Int` by default or explicitly `Int`, `Bool` or `Text`. Only the owner accesses the table directly. Export a read-only view. Without `from`, Cork tries the name without `_view`, then the sole local table.

List [database failures](tables.md#handle-database-failures) after `fails` to handle them as typed errors. They come from the library module `DatabaseErrors`.

~~~crk
module Notes export (titles, save)
owns table notes : Text
publishes view titles from notes
transaction edit(notes)

save : (Int, Text) -> Unit needs Database
save(id, title) = transaction edit do
  notes.write(id, title)
end

test "insert and replace" do
  expect titles.read(1) == None
  save(1, "First")
  save(1, "Final")
  expect titles.read(1) == Some("Final")
end
~~~

`write` returns `Unit`. `read` returns `Maybe(T)`. Both require `Database`. Outside transactions writes take effect immediately. Inside, normal return commits the declared changes together. An escaping failure, cancellation or defect [discards them](idioms.md#how-do-i-roll-back-several-writes).

### Migrations

`migration tableName version do … end` · `tableName.migrate()` · [Table authority](../lang/DECISIONS.md#58-keep-table-authority-in-the-declaring-module)

Versions start at one and increase consecutively per table. Calling `migrate()` applies pending versions together. Migration bodies return `Unit` and handle all failures. Checking and building leave the store alone.

~~~crk
owns table counters

migration counters 1 do
  counters.write(0, 10)
end

test "apply once" do
  counters.migrate()
  counters.write(0, 11)
  counters.migrate()
  expect counters.read(0) == Some(11)
end
~~~

Within migrations and transactions, access the listed tables directly. Keep helpers free of services and block parameters. The block cannot directly start another transaction, run migrations, supply services, access provider state, launch parallel work or wait. Runs and tests start with a fresh simulated store. Persistence requires a [host adapter](../lang/compiler/README.md#database-adapter).

## Time and concurrency

### Branches and traversal

`race do … end` · `parallel do … end` · `concurrent(xs, work)` · `concurrent_limit(xs, limit: n, work)` · [Scheduling](../lang/SPEC.md#72-scheduling)

Write at least two branch expressions of one result type, one per line. Use an inner block for several steps. The oldest ready task runs until it waits or finishes. Children cannot detach.

~~~crk
later : Int -> Int needs Clock
later(n) = do
  Clock.wait(milliseconds(n))
  n
end

test "winner versus ordered results" do
  expect race do
    later(5)
    later(2)
  end == 2
  expect parallel do
    later(5)
    later(2)
  end == [5, 2]
  expect Clock.now() == 7
  expect pending_children() == 0
end
~~~

- `race` takes the first success. If all fail, the first source branch supplies the error.
- `parallel` collects in source order. The first observed failure cancels siblings. Both forms join children before returning.
- `each` visits sequentially. `concurrent` and `concurrent_limit` collect in input order with parallel failure handling. The latter bounds live children. See [bounded concurrency](idioms.md#how-do-i-run-async-work-concurrently).

### Deadlines and retries

`Clock.timeout(duration) do … end` · `retry(attempts(n), delay: duration) do … end` · [Deadlines](../lang/SPEC.md#72-scheduling)

`milliseconds(n)` and `seconds(n)` make a `Duration`. `Clock.now()` reads milliseconds. Ordinary tests start at zero. Even a zero `Clock.wait` suspends. Wakes at the deadline precede expiry.

~~~crk
test "two deadlines and one delay" do
  expect retry(attempts(2), delay: milliseconds(1)) do
    Clock.timeout(milliseconds(3)) do
      Clock.wait(seconds(1))
    end
  end fails Timeout
  expect Clock.now() == 7
end
~~~

Timeout adds `needs Clock fails Timeout`. Cancellation is cooperative. `Clock.hold` models delayed cancellation. A positive literal attempt count includes the first try. Retry repeats typed failures and propagates the last one. Omit `delay` for immediate retry. A delay adds `Clock`. Repeating writes can duplicate effects.

### Cleanup and acquisition

`ensure do … cleanup status do … end` · `ensure name = acquire do … cleanup status do … end` · [Ownership and cleanup](../lang/SPEC.md#71-ownership-and-cleanup)

After children stop, Cork runs each registered cleanup once. Its `Exit` is `Completed`, `Failed`, `Cancelled` or `Crashed`. Return `Unit`, handle cleanup failures and avoid outer block parameters. Optional acquisition binds a value for both phases. If acquisition fails, neither phase runs.

~~~crk
test "cleanup keeps the original result" do
  value = ensure label = "file" do
    42
  cleanup status do
    Console.print(label <> " " <> show(status))
  end
  expect value == 42
  expect snapshot(Console) == ["file Completed"]
end
~~~

## Tests and laws

`test "title" with S = p do … end` · `law "title" for x: T, y: U when condition do … end` · [Claims](../lang/SPEC.md#81-claims-and-outcomes)

Tests can omit the supply. Every test or law needs a top-level `expect`. Use `expect e` for a true Bool, `expect e succeeds` for normal return and `expect e fails p` for a matching typed failure. Within each case, claims run in order until one fails. Verification continues with other checks.

~~~crk
test "a zero divisor" do
  expect div(5, 0) == None
end

law "exact division" for n: Int, k: Int when k != 0 do
  expect div(n * k, k) == Some(n)
end
~~~

Ordinary laws and optional filters are pure. The verifier enumerates small finite domains or samples accepted inputs. See [law checking](../lang/SPEC.md#82-checking-laws) for generators and comparison.

Use `integration test "title" do … end` or `integration contract S with S = p` for checks that require a real dependency. Run them separately with `cork verify FILE --integration`. Use only trusted adapters.

## Foreign functions

`foreign "specifier" do … end` · [JavaScript calls](../lang/SPEC.md#93-calls-in-both-directions)

Declare one or more concrete functions over transparent data. Each needs `Js` and can fail with `JsError(Text)` on throw or rejection, or `BadData(Text)` on malformed output. The host receives positional arguments followed by an `AbortSignal`.

This example requires a local host. The documentation test builds `Prices.crk` and supplies a callback returning `3` for `"tea"`. Calling `total("tea", 2)` then returns `6` inside `Ok`. The comment shows the unwrapped result.

~~~cork host
module Prices export (total)

foreign "host:catalog" do
  price : Text -> Int needs Js fails JsError, BadData
end

total : (Text, Int) -> Int needs Js fails JsError, BadData
total(sku, quantity) = price(sku) * quantity
# => 6
~~~

`host:catalog` selects callbacks supplied at application startup or per call. Relative files and installed packages can supply callable named exports. Building loads those adapters. See the [TypeScript client guide](javascript.md).

## Typed holes

`?name` · [Queries](../lang/DECISIONS.md#18-queries-and-structured-results)

A hole marks an unfinished expression. The following file intentionally fails checking with `UNFILLED_HOLE`. Save it as `Main.crk` and run `cork hole amount Main.crk` to inspect the expected type. Replace `?amount` with `42` to run it.

~~~cork fails UNFILLED_HOLE
main : () -> Int
main() = ?amount
~~~

For patterns you can adapt to your own program, continue to [Cork idioms](idioms.md).
