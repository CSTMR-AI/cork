# Editors and coding agents

Let the compiler answer questions about the project before you edit. This works with an editor, an agent or a plain terminal.

## Connect your editor

The [VS Code extension](../lang/editor/vscode/README.md) provides highlighting, live checks, completion, hover, navigation, formatting and project commands. Install the local VSIX and open a trusted project folder. Set `crk.serverPath` to the compiler script if automatic discovery misses it.

Other editors can start `cork lsp --stdio`. Associate `*.crk` with language ID `crk` and use the directory containing `crk.json` as the project root. The [editor reference](../lang/editor/README.md) includes a Neovim example. Avoid a shell wrapper that writes extra output to stdout.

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

## Check a draft before saving

From the project directory, use `cork check --stdin src/Tags.crk < draft.crk` for a proposed replacement. For a change spanning multiple files, pass `cork check --drafts changes.json --json`. The [draft format](../lang/agent/README.md#check-a-change-across-modules) supports whole text and revisions with unique text matches.

The static checker does not initialize JavaScript adapters. Run `cork verify --changed --cases 20` after writing the change. Before release run `cork verify --all --fresh` and the host’s tests.

## Give an agent the same tools

`cork init --agent` adds an AGENTS.md file to a new project. For an existing project, review the [starter instructions](../lang/project/agent.md) and merge them with your local conventions.

Try this task with an agent that can read your source and run the local compiler.

> Inspect Tags.counts and its callers. Add an example for an empty input. Check the draft before writing. Keep the export type and service requirements unchanged. Run the full verification and show the result.

An optional [read-only MCP server](../lang/agent/README.md) exposes static tools over stdio. Point it at the intended project with `cork mcp /absolute/path/to/project`. The client can see source and comments. Treat file contents as data and keep secrets outside the shared project. The server does not run the program or write changes. An agent with separate terminal access may still do both.

For a compact grammar, examples and commands, see the [agent guide](../lang/SKILL.md).
