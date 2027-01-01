# Document your modules

Put a short `#` comment directly above the module header. Describe the job the module owns and what a caller should use it for. Put another above each exported function's signature, leaving the signature and its equations together. For several lines, start each line with `#`. This is a convention for readers.

## Explain a boundary case

Save this as `Labels.crk`. The signature tells you the input and result are text. The comment tells you what appears on a blank label. The test checks that promise with ordinary spaces and a nonbreaking space (`\u{a0}`).

~~~crk
# Prepare short labels for the packing desk.
module Labels export (caption)
import Text

# Trim whitespace at both ends, including nonbreaking spaces.
# Use "Guest" if nothing remains.
caption : Text -> Text
caption(name) = do
  clean = Text.trim(name)
  if clean == "" then "Guest" else clean
end

test "a blank label still has a caption" do
  expect caption("   ") == "Guest"
  expect caption("\u{a0}") == "Guest"
  expect caption(" Ada ") == "Ada"
end
~~~

For quantities, state the units and rounding policy. For a service, explain observable side effects, when a failure can occur and whether repeating the call is safe. Give a named example for the most surprising case. Update the example, signature and comment together when the rule changes.

## Check the result

With [the compiler](getting-started.md#install-in-an-application) on your path, run these in the same directory.

~~~sh
cork format Labels.crk --write
cork format Labels.crk --check
cork verify Labels.crk --all --fresh
cork show Labels.caption Labels.crk
~~~

Expect no more formatting changes, a passing example and a description of `Labels.caption` including its signature, source and related checks. In-place formatting checks that comment text and order survive. It may adjust indentation and spacing. Read the file to check that each explanation still sits with the right declaration.

## Know where the words appear

Readers see these comments in source and in the commentary section of a [module card](modules.md#read-a-module-card). [Editor hover](tooling.md#connect-your-editor) can show the project signature. It does not attach the preceding comment. `cork find` searches the bundled library, and the site builds its library pages from that reference. The summaries for library hover, search and generated reference pages come from [dedicated example files](../lang/examples/reference), separate from project comments.

There is no project API page generator for this convention. The generated `.d.ts` exposes supported types and signatures without these comments. When [sharing a package](sharing.md), include usage notes and an example in its README.
