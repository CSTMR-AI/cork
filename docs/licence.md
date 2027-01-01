# Licence and versions

Cork uses the [ISC licence](../LICENSE). It permits use, copying, modification and distribution for any purpose, with or without a fee. Keep the copyright and permission notices in all copies. The licence disclaims warranties and liability. Read the full text for the terms.

## Why does the notice name Ian Hofmann-Hicks?

The line `Copyright (c) 2016, Ian Hofmann-Hicks` comes from the project's history. Cork began in the `lang/` directory of Daniel Groch’s fork of crocks, the JavaScript library by Ian Hofmann-Hicks and contributors. The split into a separate repository preserved that ISC notice. Cork programs do not need crocks. See [NOTICE.md](../NOTICE.md) for the history and separate font licences.

## What should I ship with a build?

A [Cork build](deployment.md) includes runtime code from this repository. The [compiler](https://github.com/CSTMR-AI/cork/blob/develop/lang/compiler/build.mjs) assembles `crk_runtime.js` from Cork sources and copies runtime declarations into `crk_runtime.d.ts`. When distributing those copies, include the project's [LICENSE](../LICENSE) with them. Keep the notices if you bundle that runtime into another file.

The repository gives no separate licence or exception for generated application code. A project policy on notice obligations for generated output beyond copies of Cork code is **not yet decided**.

## Get a specific version

As of 1 January 2027 the repository has no [GitHub Releases](https://github.com/CSTMR-AI/cork/releases) or [Git tags](https://github.com/CSTMR-AI/cork/tags). The [changelog](../CHANGELOG.md) describes previews. A package version can cover several revisions.

**Current development build.** [Packing this checkout](getting-started.md#install-in-an-application) at **0.2.0-preview.3** creates `cstmr-ai-cork-0.2.0-preview.3.tgz`. Review the [breaking changes](../CHANGELOG.md#breaking-changes) before switching to this unreleased preview. Rebuild the JavaScript, declarations and runtime together and keep the previous output for rollback.

**Historical example.** Download the [0.1.0-preview.3 baseline source ZIP](https://github.com/CSTMR-AI/cork/archive/223fb7614328e1ce99e6d8a29f020f234e606652.zip) and extract it. Alternatively, in a fresh clone, run `git switch --detach 223fb7614328e1ce99e6d8a29f020f234e606652` and compare `git rev-parse HEAD` with that full commit ID. Substitute the desired commit to select another revision.

From the extracted or checked-out root with Node.js 24, run `node lang/cork version --json`. Save the compiler digest with the commit ID. For an installed application keep the matching package archive and lockfile together. See [Upgrade Cork](upgrading.md) for comparisons and rollback.
