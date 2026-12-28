# Changelog

## 0.1.0-preview.1

First standalone Cork developer preview. This is a preview package for testing and evaluation. It targets Node.js 24 and draft 3 of the language specification.

### Language and tools

- The compiler checks explicit types, services, failures and patterns, then emits ES modules and TypeScript declarations.
- Examples, laws, service contracts, a simulated clock and replay support testing.
- The CLI includes project starters, formatting, build checks, source maps, help, library examples and structured diagnostics.
- Language server, VS Code and read-only MCP support share the compiler’s static analysis.

### New in the standalone distribution

- Cork has its own package, command, artwork, guides and offline documentation site.
- The playground includes a repairable print-preview example and examples from the guides.
- Local package tests exercise both binary names and all three project starters after an offline install.

### Compatibility

The `crk` command, `.crk` extension, `crk.json`, runtime filenames and protocol names remain available. See [the migration guide](docs/migration.md) before switching a pinned application.

Syntax, APIs and generated code may change during the preview. Rebuild the complete output with the same compiler version and run your application’s own tests after upgrades.
