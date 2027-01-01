# Security policy

Cork is a developer preview. Use the current source or preview build for reports. There is no long-term support schedule. Pin the compiler and its lockfile when integrating it into an application.

## Report privately

Please keep vulnerability details, exploit demonstrations, private source and credentials out of public issues and discussion threads.

1. Open the repository’s **Security** tab and choose **Report a vulnerability** if it is available.
2. If private reporting is unavailable, use a verified private contact on the maintainer’s GitHub profile. If none is listed, ask the maintainer to enable private vulnerability reporting without disclosing any details publicly.
3. Include the affected version, operating system, expected behaviour and observed impact. Use a minimal reproduction with invented data. Remove secrets and local paths before sharing.

## Know what runs

Read [Security and capabilities](docs/security.md) for the application threat model, input validation and adapter boundaries.

`cork check` performs static checks without initializing project adapters. Build, run and verification can load JavaScript and execute module initialization. Integration tests may contact real services. Review projects, dependency scripts and adapters before running them. Run unfamiliar code in an isolated environment without production credentials.

The browser playground runs explicit actions in a fresh worker with a time limit. It has no project filesystem, external adapters or integration tests. A worker is a responsiveness measure and has finite resources. Only run source you trust.

The language server and MCP server can read project source. Be deliberate about the folders and clients you connect. Check diagnostics, replay tokens, source maps and verification reports for private data before sharing them.

## Download integrity

The documentation build produces a SHA-256 checksum next to the compiler archive. Compare it with a trusted copy before installing. A checksum downloaded from the same location can detect corruption. It cannot independently establish who built the archive.
