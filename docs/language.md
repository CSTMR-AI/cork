# Read a program

A customer has pasted a name with spaces around it. We want a tidy salutation and we need to keep the space inside “Sam Lee”.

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

A larger module can declare indented inner modules. `module Billing export (Refunds)` may contain `module Refunds export (total) ... end`, and other files use `Billing.Refunds.total()`. Only inner modules listed in the parent header are public. With `import Billing (Refunds)`, you can write `Refunds.total()`. References to nested types and services through that short name also count in `cork arch diff`. Re-exporting a sibling creates a dependency on it even when no function refers to it. `cork arch diff` reports that edge, and the checker rejects cycles through re-exports.

Choose distinct names for a type and a nested module in the same scope. Declaring both as `Charge` gives `name collision Charge`, even when the header omits that name. Cork reserves the module name `Prelude` at every level so `Prelude.Clock.now()` always refers to the built-in clock.

An exported constructor can share a name with a hidden record. If `Tag(..)` exports a constructor called `Secret`, you can use it to make a `Tag`. The checker restricts direct record construction and field access to the defining module. A consumer can still construct an opaque record by [decoding an error payload (#9)](https://github.com/CSTMR-AI/cork/issues/9).

`import Charge (rate)` makes both `rate()` and `Charge.rate()` available. If a nested module in scope is also named `Charge`, the checker reports `ambiguous qualifier Charge`. Rename the nested module and update its calls, or remove the import if you only need the nested module.

A module can also declare `uses Billing.Refunds` to make that dependency available for qualified references. When `uses` is present, declare each import there. Both sides of a provider binding can use a dotted module name, as in `with Billing.Payments.Charge = Billing.Payments.fixed do`. `cork check` warns when a module has high fan-in, and `cork arch diff --base REF` compares modules, visibility, exports and dependencies against a git ref. Hiding a parent also marks its public descendants as private. Both snapshots must resolve imports and names. A local service call adds no dependency on a module with the same name. Review the [known diff limits](roadmap.md#known-limits) for interface requirements, source directories and equivalent types.

Changing an exported function's parameter or return type changes its signature. Replacing `fee() = 42` with the constant `fee = 42` also changes the export. For a function in `Billing.Payments`, the diff prints `~ export Billing.Payments.fee` and lists the name in `exports.changed` with `--json`.

The diff also reports type parameters, opacity and interface requirements. Adding a parameter to a type changes its public signature even if the module hides all its fields. Editing just those hidden fields leaves the signature unchanged.
