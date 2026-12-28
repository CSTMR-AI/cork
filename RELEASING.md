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
| `dgroch-cork-VERSION.tgz` | Installation in an existing npm project |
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

Once the new repository is accessible, set `repository`, `bugs.url` and `homepage` in the root package.json. Set the VS Code package’s `repository` with `directory` set to `lang/editor/vscode`, then remove `--allow-missing-repository` from the extension packaging command. Check the source, issue tracker and documentation links before sharing them. Configure private vulnerability reporting or a private maintainer contact. Keep the ISC notice, attribution and font licenses with the relevant materials. Review the release diff, package contents and generated site for private data. Publish only the selected versioned files for that release.

The repository preview image is [assets/social-preview.png](assets/social-preview.png). The static site output is `dist/`. A static host must support nested paths, local JavaScript, Blob workers and downloads. The site needs no API credentials or application server.
