# Effects and failures

A Cork signature can tell you what a function needs from its caller and what can go wrong. Leave both clauses out and you promise that neither set contains anything.

## Keep the printer out of preview

Open the [playground](../lang/playground/README.md) and select **Print preview**. Press **Check**. There is one unwanted line in the body.

~~~text
Printer.print(name)
~~~

The diagnostic is `preview omits needs Printer`. You could add `needs Printer` to the signature and supply a printer when calling it. That would give a preview permission to print. Here is the version we actually want.

~~~crk
service Printer do
  print : Text -> Unit
end

preview : Text -> Text
preview(name) = do
  "Dear " <> name
end

test "a preview stays on screen" do
  expect preview("Ada") == "Dear Ada"
end
~~~

A service describes operations. Declaring one makes its name available. Calling one requires the service. A caller must provide it or pass on the requirement in its own signature. That applies to evaluated arguments and alternate branches too.

## Handle one failure

Use `fails` when a caller needs to decide what to do. A zero quantity means no copies were requested. A negative quantity is a mistake. Only the first case gets a default.

~~~crk
error Missing
error Negative(Int)

quantity : Int -> Int fails Missing, Negative
quantity(n) = if n < 0 then fail Negative(n) else if n == 0 then fail Missing else n

copies : Int -> Int fails Negative
copies(n) = match attempt do
  quantity(n)
end do
  Ok(value) -> value
  Err(Missing) -> 1
  Err(problem) -> fail problem
end

test "default only a missing quantity" do
  expect copies(0) == 1
  expect copies(2) == 2
  expect copies(-3) fails Negative(-3)
end
~~~

`attempt` turns a local typed failure into an `Err` value. Success becomes `Ok`. It keeps any service requirements. After `Err(Missing)`, the remaining error can only be `Negative`. The final match arm sends it back to the caller.

## Read an error union

The result inside the match has type `Result(Int, Errors(Missing, Negative))`. The order of those two error names has no significance. An arm for `Negative(-1)` handles one payload. `Negative(_)` covers the whole alternative. Use `Err(_)` only if every remaining error deserves the same treatment.

A direct error can fit a larger error union. Wrapping that error in a `List` or `Result` does not make the whole container interchangeable with another one. Give branches a common target at construction, or explicitly transform their contents.

## Pass work to another function

An ordinary function parameter is pure. A parameter marked `do` may receive work that uses a service or raises a failure. The caller accounts for the block’s effects even if the callee skips it.

~~~crk
error PaperJam

invoke : (do () -> Int) -> Int
invoke(work) = work()

print_batch : () -> Int fails PaperJam
print_batch() = fail PaperJam

test "the caller sees the failure" do
  expect invoke(print_batch) fails PaperJam
end
~~~

Call a block directly or forward it to another block parameter. It cannot be saved for later. A block failure travels through the callee’s local `attempt` to the caller, even when the callee can raise an error with the same name. See the [specification](../lang/SPEC.md) for the full rules.

Next, [put examples and laws next to the rule](testing.md) or [supply a service](services.md).
