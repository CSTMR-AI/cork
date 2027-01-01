# Read a program

A customer has pasted a name with spaces around it. We want a tidy salutation and we need to keep the space inside “Sam Lee”.

As you read, look up individual forms in the [syntax reference](syntax.md) or find a familiar task in [Cork idioms](idioms.md).

~~~crk
import Text

greeting : Text -> Text
greeting(name) = "Dear " <> Text.trim(name) <> ","

main : () -> Text
main() = greeting("  Sam Lee  ")

test "keep both names" do
  expect greeting("  Sam Lee ") == "Dear Sam Lee,"
end
~~~

Read the signature first. `greeting` takes `Text` and returns `Text`. Its equation joins pieces with `<>`. `Text.trim` comes from the imported module. Calls use parentheses even for zero arguments. Double quotes delimit text and `#` starts a comment.

## Follow a value through a pipe

A print run has several names. Trim each one, discard blanks and count what remains.

~~~crk
import Text

named_cards : List(Text) -> Int
named_cards(names) = names
  |> map(Text.trim)
  |> filter(name -> name != "")
  |> length()

main : () -> Int
main() = named_cards(["Ada ", "  ", " Sam Lee"])
~~~

The result is `2`. A pipe puts the previous value in the first argument of the next call. `names |> map(Text.trim)` means `map(names, Text.trim)`. The expression `name -> name != ""` is a small function. Use `map` with pure functions. [Effects](effects.md) need a different kind of callback.

## Name intermediate results

A `do` block lets you introduce bindings. The last expression gives the result. Earlier expression steps return `Unit`, written `()`. To discard a non-unit value deliberately, bind it to `_`.

~~~crk
import Text

label : Text -> Text
label(raw) = do
  name = Text.trim(raw)
  if name == "" then "For you" else "For " <> name
end

main : () -> Text
main() = label("  ")
~~~

The output is `"For you"`. Both sides of an `if` must agree on the result type. There is no separate `end` for `if`. Only the enclosing block needs one here.

## Keep numbers precise

Use `Int` for whole counts, `Decimal` for fixed-point values with six fractional digits and `Float` for floating-point calculations. A decimal literal carries a `d` suffix. Choose conversions explicitly. Division by a computed integer returns a `Maybe` because the divisor could be zero.

~~~crk
test "split a batch" do
  expect div(12, 3) == Some(4)
  expect div(12, 0) == None
  expect 0.1d + 0.2d == 0.3d
end
~~~

## Share a module

Save this example as `Cards.crk`. Its public API contains one function. A module importing `Cards` can call `Cards.greeting("Ada")`. Helper functions stay private unless you list them in the header.

~~~crk
module Cards export (greeting)
import Text

greeting : Text -> Text
greeting(name) = "Dear " <> Text.trim(name) <> ","

test "trim the ends" do
  expect greeting("  Ada ") == "Dear Ada,"
end
~~~

A file without a header acts as `Main`. Give other files unique module names. Use `cork format FILE` to preview formatting or `cork format --write` to apply it. Now [choose data types for a card order](types.md).

On `develop`, a file can also contain nested modules. Export a child to make it visible to outside Cork callers. See [nested modules and architecture diffs](modules.md) for private helpers, qualified imports, `uses` and reviewing changes against Git. See [guarantees and limits](guarantees.md#opaque-records) before relying on a hidden representation.
