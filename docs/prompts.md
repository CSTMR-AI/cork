# Agent prompts

Pick a task, edit the prompt and paste it into your coding agent. Start with [a card preview](#build-your-first-cork-program), [rewrite an app](#rewrite-my-application-in-cork) or [review a diff](#review-a-change-without-editing).

## Build your first Cork program

The prompts clone `main`, the released line (0.1.0-preview.2). Use this local checkout for unreleased `develop` features (package 0.2.0-preview.3).

Open a fresh workspace in your agent. Give it Node.js 24 and access to [the source](getting-started.md#from-a-checkout) or attach the ZIP.

~~~prompt first
Build a greeting-card preview in Cork on Node.js 24. Use the local
Cork checkout or get the released line in a fresh directory with
git clone --branch main https://github.com/CSTMR-AI/cork.git
Skip npm installs. Work from the folder containing lang/cork.

Run node lang/cork learn and node lang/cork init cards --agent.
Use a fresh cards directory. Read cards/AGENTS.md and cards/crk.json.

Replace cards/src/Main.crk with a pure preview : Text -> Text and
main(). Trim outer spaces. Test "  Ada  " → "Dear Ada", "Sam Lee" →
"Dear Sam Lee" and blank input → "Dear friend". Have main() call
preview("  Ada  "). Keep the printer out of it.

Run these commands and show the code, output and any failures.
node lang/cork check cards
node lang/cork run cards
node lang/cork verify cards --all --fresh
node lang/cork build cards
~~~

**What to look for** · The program returns `"Dear Ada"`. The three examples exercise the name rule. The checker enforces the promise that `preview` needs no services. [Run a working answer](#check-the-first-answer) or [see how the checker catches a print call](effects.md).

## Rewrite my application in Cork

Open your app in the agent and give it a [trusted copy of Cork](getting-started.md#install-in-an-application). This prompt asks for the whole application. It keeps the release decision with you.

~~~prompt rewrite
Rewrite my application in Cork. Preserve what users can do, the UI,
public APIs, data formats and deployment behaviour. Work on a branch.
Leave the live app and production data alone.

Read the project instructions. Use Node.js 24. If @cstmr-ai/cork
is installed locally, run npx --no-install cork learn. Otherwise use
the project’s pinned compiler or get the released line separately with
git clone --branch main https://github.com/CSTMR-AI/cork.git
Run node lang/cork learn from that checkout. Never install the npm
package named cork.

For an authorised study on a build with feedback support, run
`cork learn feedback`. Use one anonymous session per agent,
worktree and task. Record friction, workarounds,
host dependencies, prevented defects and successful patterns with
`cork feedback record --json`. Report intended behaviour separately
from compiler and test success. Keep customer data, private source
and credentials out. Inspect, stop and review a local export. Never
send it automatically.

Run the app’s tests and build first. Map the user journeys, inputs,
outputs and failures. Record existing issues. Check for crk.json
before creating a new project with init and --agent. Keep generated
files and packaging reproducible from a clean checkout.

Work through every feature in small, working steps. Put the domain
types, decisions, validation, formatting, state transitions, workflows
and error handling in .crk files. Keep JavaScript or TypeScript only
where Cork needs a host API. Give each adapter a narrow contract and
explain why it must stay. Check the adapters again for leftover rules.

Use closed command variants and distinct validated ID types.
Recheck consent and ownership at the point of action after waiting.
Test ordered, missing, duplicate and forbidden calls using provider
snapshots and, where available, Trace. Check rollback and lost
replies. Preserve pins.
Separate authored checks, generated laws and independent parity.

For each feature, compare old and new behaviour on ordinary inputs,
edge cases and failures. Use safe fixtures and simulated services.
Run Cork check, verify --all --fresh and build, then the relevant host
and UI tests. Fix regressions and continue through the whole app.

Finish with a feature-by-feature comparison, the commands and actual
results, and an inventory of remaining handwritten host code. Identify
anything blocked or untested. Do not deploy or switch live traffic.
~~~

**How to review the result** · Pick a button and trace a click. In a card app the host can read a browser event or call the print driver. Cork should decide whether an order is printable, how to group a batch and what a failed print means. A TypeScript adapter that still makes those decisions has more work to move.

If you want to evaluate Cork before committing to a rewrite, [try one module](#bring-cork-into-a-javascript-or-typescript-app).

## Try a rule of your own

Replace the first paragraph with your rule, two ordinary examples and a boundary. Keep the amounts and units explicit.

~~~prompt rule
Build a Cork function that decides whether shipping is free. The input
is a subtotal in whole cents. 4999 returns false, 5000 returns true
and 5001 returns true. A negative subtotal never qualifies.

From the Cork checkout use Node.js 24 and node lang/cork. Read
learn syntax and learn testing. Create a fresh project with
init shipping --agent. Read shipping/AGENTS.md and shipping/crk.json.
Keep the rule pure. Use Int and Bool. Add example tests including the
boundary and a law that increasing a qualifying subtotal by one cent
keeps it eligible. Make main() demonstrate the boundary.

Use the same compiler to check, run and build shipping.
Run node lang/cork verify shipping --all --fresh. Show the result,
test counts and any counterexample. Distinguish sampled evidence
from a proof.
~~~

[Learn about examples and laws](testing.md) · [Read the type guide](types.md)

## Bring Cork into a JavaScript or TypeScript app

[Install the compiler archive](getting-started.md#install-in-an-application) in the app first. This trial leaves the current implementation in service.

~~~prompt adopt
Read this app’s project instructions and tests. Use the installed
@cstmr-ai/cork compiler with Node.js 24. If it is missing, ask me for
the trusted compiler archive. Never install the package named cork.

Find one small deterministic business rule with clear tests. Explain
its inputs and outputs. From the app root, if trial is free, run
npx --no-install cork init trial --template library --agent
Read trial/AGENTS.md and trial/crk.json. Replace the
word counter and its sample client with the rule in .crk and a small
comparison script. Leave UI, I/O and production imports unchanged.

Use the same local CLI to check trial, verify trial --all --fresh and
build trial. Call the generated module from JavaScript. Compare both
implementations on normal and boundary inputs. Account for Cork Int
arriving as bigint. Run relevant host tests without live services.
Show the diff, commands, real results and any mismatches. Stop before
switching production traffic.
~~~

[Compare two implementations](adoption.md) · [Read the JavaScript boundary](javascript.md)

## Change an existing Cork project

Pair this prompt with a request. For the card project, try “Collapse repeated spaces between names, so `Sam   Lee` becomes `Dear Sam Lee`.”

~~~prompt change
Implement my requested change in this Cork project. Read AGENTS.md
if present and locate crk.json. Use the trusted local compiler. Start
with doctor and explore. Inspect the affected declaration and its
callers with context Module.function --max-bytes 4096 --json, using
the real name. Use find or library to check the APIs you need.

Add an example that fails before the fix. Edit .crk source and keep
the public signature, needs and fails stable unless my request
requires a new contract. Explain any such change before applying it.
Never edit generated code by hand.

Run check --suggest --json, verify --all --fresh and build with the
local compiler. Run relevant host tests. Avoid real integrations.
Show the before and after results, changed files and any gaps.
~~~

[Find a declaration and its callers](tooling.md#understand-a-change) · [Check a draft](tooling.md#check-a-draft-before-saving)

## Fix a checker error

Use this in a failing project. Include the behaviour you want to preserve, such as “A preview must never contact the printer.”

~~~prompt fix
Reproduce the first error in this Cork project using the local compiler
with check --suggest --json. Read the source, the failing signature
and its callers. Explain the mismatch in plain language.

Fix the cause with the smallest source change. Preserve the intended
behaviour. Do not add needs or fails just to silence the checker,
weaken an assertion, remove a test or edit generated JavaScript.
If a contract decision is unavoidable, stop and explain the choices.

Add a regression example. Repeat check and run
verify --all --fresh on trusted local code. Avoid live services.
Show the original diagnostic, the diff and the actual verification
result.
~~~

[Understand a missing service or failure](troubleshooting.md#a-signature-omits-needs-or-fails)

## Review a change without editing

Use this before merging. A static review can run even when you have no credentials for the app’s services.

~~~prompt review
Review the current Cork diff. Leave files unchanged and post nothing.
Read project instructions and crk.json. With the trusted local Cork
compiler run check --suggest --json. Inspect callers and host
boundaries with explore, context and interop where applicable.
Do not build, run the app, load adapters or invoke integrations.

Look for changed needs or fails, swallowed failures, missing boundary
cases, unsafe numeric conversions and tests that could pass for the
wrong reason. For each concrete finding give the file and line, a
small input, expected and actual behaviour, and a proposed fix.
Separate observed diagnostics from predictions. If there are no
findings, say so and list what remains untested.
~~~

## Check the first answer

One possible solution for `cards/src/Main.crk` follows. Compare behaviour and the signature. Your agent may choose different names or equations.

~~~crk
module Main export (main)
import Text

preview : Text -> Text
preview(raw) = do
  name = Text.trim(raw)
  if name == "" then "Dear friend" else "Dear " <> name
end

main : () -> Text
main() = preview("  Ada  ")

test "trim the edges" do
  expect preview("  Ada  ") == "Dear Ada"
end

test "keep the space between names" do
  expect preview("Sam Lee") == "Dear Sam Lee"
end

test "greet a friend when the name is blank" do
  expect preview("   ") == "Dear friend"
end
~~~

You can repeat the checks yourself from the Cork checkout.

~~~sh
node lang/cork check cards
node lang/cork run cards
node lang/cork verify cards --all --fresh
node lang/cork build cards
~~~

## Get prompts in the terminal

Run `node lang/cork learn prompts` to list the tasks. Print one with `node lang/cork learn prompt first` or `node lang/cork learn prompt rewrite`. With the [installed compiler](getting-started.md#install-in-an-application) use `npx --no-install cork learn prompt review`. An agent using [MCP](../lang/agent/README.md) can request the same text from `crk_learn` with the topic `prompt review`.

The prompts assume a trusted project. The npm package named `cork` is unrelated. [Build and verification can load JavaScript](../SECURITY.md#know-what-runs). Use sample inputs, keep credentials out of prompts and check the reported commands before relying on the results.
