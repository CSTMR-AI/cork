# Package a Cork preview

This process builds local artifacts. Publishing a repository, a site, an npm package or a VS Code extension is a separate action.

## Check the source

Use a clean checkout, Git and Node.js 24. Review the [changelog](CHANGELOG.md) and [migration notes](docs/migration.md). Keep the preview version, lockfile, archive names in the install guides and compatibility notes together.

~~~sh
npm ci --ignore-scripts
npm run test:all
~~~

Set `CHROMIUM` to the absolute path of a local Chromium binary, then run `npm run test:browser` and `npm run test:offline`. The second command exercises every library example through the offline editor. The [VS Code guide](lang/editor/vscode/README.md) explains how to build and test a local extension.

## Build downloads

Run `npm run release:pack` from the repository root. The command uses the committed source for the ZIP and npm’s file selection for the compiler package. It writes versioned files under `release/`. Check `SHA256SUMS.txt` and `REVISION.txt` alongside them. The build also adds the source ZIP to the portable documentation. The final `dist/downloads.html` lists the complete kit and docs ZIP for hosting. Those two ZIPs stay outside the portable downloads to avoid an archive containing itself.

| Output | Intended use |
| --- | --- |
| `cork-VERSION.zip` | Source, docs, playground, installation archive and a starting guide |
| `cork-VERSION-source.zip` | Source checkout with lockfile and contribution files |
| `cork-VERSION-docs.zip` | Portable documentation with a local server that needs only Node.js |
| `cstmr-ai-cork-VERSION.tgz` | Installation in an existing npm project |
| `cork-playground.html` | Single-file editor with local compiler and standard library |
| `cork-language-VERSION.vsix` | Optional, separately versioned VS Code client |

The site build accepts these optional environment variables.

- `CORK_VSIX` points to a locally built, verified extension. Its name must match the extension manifest. The build copies it into the site and includes it in the checksum file.
- `CORK_REPOSITORY_URL` is the canonical HTTPS URL of the accessible source repository. It adds GitHub links to the website.
- `CORK_SITE_URL` is the canonical HTTPS base for the deployed documentation. It enables absolute page and social image metadata. Relative navigation still works under a subdirectory.

To regenerate the 1280 × 640 social preview with the local fonts and artwork, set `CHROMIUM` and run `npm run social:card`. Review and commit the image before packaging.

## Verify as a new user

Extract the complete ZIP outside the checkout. Open `START-HERE.md`, use `node serve.mjs` from the extracted `cork-docs` directory and try the print-preview exercise. In the extracted `cork` directory run the README quick start without installing dependencies. Compare the package checksums and test the exact compiler archive in a fresh application.

## Before distributing publicly

Check that [the repository](https://github.com/CSTMR-AI/cork), [the issue tracker](https://github.com/CSTMR-AI/cork/issues) and the documentation are available to the intended audience. Confirm links work from a signed-out browser before a public launch. Configure private vulnerability reporting or a private maintainer contact. Keep the ISC notice, attribution and font licenses with the relevant materials. Review the release diff, package contents and generated site for private data. Publish only the selected versioned files for that release.

The repository preview image is [assets/social-preview.png](assets/social-preview.png). The static site output is `dist/`. A static host must support nested paths, local JavaScript, Blob workers and downloads. The site needs no API credentials or application server.

### Visual review before publish

Before any corklang.dev publish, run `npm run uat` against the candidate site. Follow the instructions in `site/uat/UATS.md`. A reviewer must look at the UAT run’s screenshots at both desktop and mobile widths. Attach the UAT report to the publish request. Code review alone is not enough.

## Prepare the npm preview

The CLI is called `cork`. The package name is `@cstmr-ai/cork`. The unscoped package belongs to another project. GitHub and npm manage organization membership independently. Before a public release, confirm control of the `cstmr-ai` scope on npm and the publishing rights of the intended release account. Use two-factor authentication and keep tokens out of the repository.

From the root of the checkout, inspect the exact archive built above. These commands make no publication.

~~~sh
npm whoami --registry=https://registry.npmjs.org
npm publish ./release/cork-0.2.0-preview.3/cstmr-ai-cork-0.2.0-preview.3.tgz --dry-run --ignore-scripts --access public --tag next --registry=https://registry.npmjs.org
~~~

A dry run checks the package contents and metadata. It cannot establish scope ownership or reserve a name. The first successful publish registers the package. Use the `next` tag for previews and verify the exact version from a clean install before documenting any registry install command. Keep using the archive instructions until that succeeds. VS Code Marketplace publisher access is separate.

## Compatibility sign-off

Follow the [Stability Charter](docs/stability.md). Review new assessments, verify
each regression and retain the JSON output of `node scripts/stability/check.mjs`
beside the release record. Review every addition and stop for any unexplained
difference. Verify against supported application pins in authorised environments.
Record unavailable comparisons and remaining risks. Confirm rollback before
recommending adoption. Do not publish private reports or package the evaluation
workspace. A successful local pack never grants publication approval.
