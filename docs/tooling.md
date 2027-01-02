# Editors and coding agents

Let the compiler answer questions about the project before you edit. This works with an editor, an agent or a plain terminal.

[Pick a starter prompt](prompts.md) for a new project, a migration, a fix or a review. Run `cork learn prompts` to get the same list offline.

## Connect your editor

The [VS Code extension](../lang/editor/vscode/README.md) provides highlighting, live checks, completion, hover, navigation, formatting and project commands. Install the local VSIX and open a trusted project folder. Set `crk.serverPath` to the compiler script if automatic discovery misses it.

Other editors can start `cork lsp --stdio`. Associate `*.crk` with language ID `crk` and use the directory containing `crk.json` as the project root. The [editor reference](../lang/editor/README.md) includes a Neovim example. Avoid a shell wrapper that writes extra output to stdout.

## Highlight Cork on GitHub

Commit the `.gitattributes` file that `cork init` creates. If your project already has that file, the starter leaves it untouched. For an existing project, add this line to `.gitattributes` in the directory containing your Cork sources or at the repository root.

~~~gitattributes
*.crk linguist-language=Nim -linguist-detectable
~~~

[GitHub Linguist](https://github.com/github-linguist/linguist/blob/main/docs/overrides.md) uses Nim’s colouring for `.crk` files until Cork has its own entry. The second attribute keeps those files out of Nim’s language statistics. Some Cork keywords, such as `expect`, look like function names. No Nim installation is needed.

The rule applies to source files. Markdown code fences and your editor choose their own highlighting. Use the [Cork extension](../lang/editor/vscode/README.md) for the language’s own grammar. If the GitHub app displays plain text, try opening the file in your browser.

## Find a function by intent

Run these in a checkout with `node lang/cork` or use your installed command.

~~~sh
cork find "round money"
cork find Number.to_cents --source
cork library Text
cork search "Text -> Bool" --library
~~~

`find` returns an example with a signature. `search` matches types. Replace an unknown expression with `?calculate`, then use `cork hole calculate` in your project to inspect the expected type and candidates. Fill the hole before building.

## Understand a change

Create the [library starter](getting-started.md#choose-a-starter) with `cork init tags --template library --agent`. Inside `tags`, try these commands.

~~~sh
cork doctor
cork explore
cork context Tags.counts --max-bytes 4096 --json
cork check --suggest --json
~~~

`doctor` checks paths and build state. `explore` maps the project. `context` gives a bounded slice of a declaration, related types, checks and callers. `--suggest` can include proposed edits. A proposed fix can change a public contract. Read it before applying it.

## Ask what a change can reach

`cork impact NAME` starts at one declaration. It lists direct and transitive callers, table owners and views, required services, laws, tests and contracts, with one path to each. Add `--json` for the same report as data.

**Not checked by the docs tests.**

~~~sh
node lang/cork impact Billing.limit
~~~

An item marked `conservative` is reached only through an uncertain step: a service call whose provider the caller does not choose, a foreign function, or data written to a table.

Every check is listed as `not run`. The command writes nothing. It does not list the checks that `verify` generates for derived instances. Use `cork verify --all --fresh` to learn what passes.

### What impact cannot see

An empty list means that the checked Cork declarations hold no path. It does not show that a change is safe.

- Host code is not read. This covers the JavaScript behind a `foreign` function, adapters, and callers of your exports. A change there selects no declaration.
- Manifest settings, compiler and package upgrades, and data already in a database are not compared. Other projects that depend on this one are not searched.
- The checks that `verify` generates for derived instances are not listed.
- You select a whole declaration. A constructor, a record field, a provider or implementation method, a module header and an import cannot be selected. Select the type, provider, implementation or function that holds the change.
- Fields and constructors are not told apart. A change to a type reaches every user of the type, including users the change leaves alone.
- A generic function with a `given` requirement is not listed for an implementation. Its caller chooses the implementation and is listed.
- A provider is linked to every user of its service, even one that a particular run binds to another provider. These items are marked `conservative`.

## Check a draft before saving

From the project directory, use `cork check --stdin src/Tags.crk < draft.crk` for a proposed replacement. For a change spanning multiple files, pass `cork check --drafts changes.json --json`. The [draft format](../lang/agent/README.md#check-a-change-across-modules) supports whole text and revisions with unique text matches.

The static checker does not initialize JavaScript adapters. Run `cork verify --changed --cases 20` after writing the change. Before release run `cork verify --all --fresh` and the host’s tests.

## Give an agent the same tools

`cork init --agent` adds an AGENTS.md file to a new project. For an existing project, review the [starter instructions](../lang/project/agent.md) and merge them with your local conventions.

Try this task with an agent that can read your source and run the local compiler.

> Inspect Tags.counts and its callers. Add an example for an empty input. Check the draft before writing. Keep the export type and service requirements unchanged. Run the full verification and show the result.

An optional [read-only MCP server](../lang/agent/README.md) exposes static tools over stdio. Point it at the intended project with `cork mcp /absolute/path/to/project`. The client can see source and comments. Treat file contents as data and keep secrets outside the shared project. The server does not run the program or write changes. An agent with separate terminal access may still do both.

For a compact grammar, examples and commands, see the [agent guide](../lang/SKILL.md).

## Read the documentation as Markdown

Point an agent at `llms.txt` at the root of the documentation site. It lists a Markdown copy of each guide and library page with its size, so the agent can load the parts it needs. Replace `.html` with `.md` in a documentation or library page address to get the same copy. `llms-full.txt` holds the language documentation in one file. With a local compiler, `cork learn` and `cork find` answer the same questions offline.
