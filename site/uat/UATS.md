# Cork website acceptance tests

Use Node.js 24 and a clean Chromium profile. From the repository root run
`npm ci --ignore-scripts` and set `CHROMIUM` to a Chromium executable, or
install the pinned browser with `npx playwright-core install chromium`.

- For the candidate, run `node site/build.mjs` then `npm run uat`. With no
  `BASE_URL` the runner serves only `dist/` on a temporary loopback port.
  Like the existing browser tests it replaces the external experiment
  script with an empty response for this local build.
- For a deployed site, run `BASE_URL=https://corklang.dev npm run uat`.
  Use a public HTTP(S) site root, including any path prefix, without
  credentials, query or fragment. Clipboard tests need HTTPS or loopback.
  Deployed scripts run normally. Only test trusted sites.
- Review `uat-report/report.md`, `report.json` and `screenshots/` together.
  Save these files before the next run. The build label comes from the
  target's documentation. The runner revision identifies the test checkout.

## Visual review before publish

Before any corklang.dev publish, a reviewer must look at the UAT run’s
screenshots at both desktop and mobile widths. Check wrapping, clipped
controls, overlays and legibility. Attach the UAT report to the publish
request. Code review alone is not enough.

## Journeys

Exercise the interactive journeys at 1440 × 900 and 360 × 800 with touch
on mobile. Use the mobile drawer when the catalog is collapsed. For the
site sweep, start at home and follow internal links recursively, including
docs, library, source viewers and the standalone playground. Include every
HTML file in a local build, even an unlinked one. Resize each page after
fonts load. Keep collecting failures after an individual check fails.

| ID | User journey and steps | Expected result |
| --- | --- | --- |
| UAT-HOME-01 | As a new visitor, open home, read the headline, detect the preview error and apply the fix. | The hero and start link are visible. The checker identifies the missing Printer dependency, then the test passes. |
| UAT-NAV-01 | As a reader, inspect the top nav and sidebar on every docs and library page. On mobile open the main menu, dismiss it with Esc and expand the chapter menu. | Docs, Prompts, Library, Playground and Downloads lead to their sections. Both chapter menus contain the section’s chapters and mark the current page. The standalone starter instructions have no chapter entry. The Spanish guide replaces the English chapter. |
| UAT-SEARCH-01 | Open search, enter “round money”, inspect results and press Esc. | Number.to_cents appears first with its library link. Esc dismisses the dialog. |
| UAT-COPY-01 | Copy the home example, an editable agent prompt and playground code. Read the clipboard after each click. | Each copy exactly matches the corresponding code or field value. |
| UAT-PLAY-01 | Load First program from Examples, click Check and then Run. | The editor shows the selected sample. Check passes and Output shows 42. |
| UAT-PLAY-02 | Replace the example with a compact main returning 42, click Format, then Reset. | Format rewrites the code and reports success. Reset restores the original source and clears the edited state. |
| UAT-PLAY-03 | Follow a Try next chip, then choose Try a program from From the guides. | Each selection changes the title and source. The guide lesson has the right category and runs to 42 with a passing test. |
| UAT-MOBILE-01 | On mobile open the playground drawer. Close via the shade, Esc, close button and sample selection, reopening between attempts. Click in the editor. | The drawer and shade open together. Both disappear each time, the toggle collapses, header and main are no longer inert and the editor receives focus. |
| UAT-LANG-01 | As an English reader, inspect pages for Spanish instructions, including the playground catalog. | English pages declare English and contain no Spanish guide headings or prose. Explicit links to the translation, source code and the separate lesson check below are excluded. |
| UAT-LANG-02 | In the English playground inspect the actual From the guides buttons up to the Library heading. | The English lesson is present. “Prueba un programa” must be absent even when the Spanish deep link still works. |
| UAT-LANG-03 | Switch Get started to Español and read from Primeros pasos to Para continuar, including the download instructions, lists and table. | The whole article is marked Spanish and its prose matches the hand-maintained Spanish guide. Generated download text is Spanish. Shared site chrome, code and literal control names such as Run keep their original labels. |
| UAT-LINKS-01 | Follow every same-origin anchor and Markdown alternate, including downloads. Resolve relative URLs, drop fragments and deduplicate destinations. | Each URL returns HTTP 200 directly. Log the referring page and bad destination. The recipes route has its own check even if unlinked. |
| UAT-LINKS-02 | Request `examples/recipes/` under the site root directly. | HTTP 200, including when there is no menu link. |
| UAT-DOWNLOAD-01 | Open Downloads from the main menu and click the compiler archive. | The browser saves a nonempty archive with the advertised versioned filename. |
| UAT-CONSOLE-01 | Watch the browser console and uncaught exceptions throughout the sweep and interactions. | No error messages or uncaught exceptions. The separate HTTP probes do not count as page interactions. |
| UAT-LAYOUT-01 | Read every page at 360, 768, 1024, 1280 and 1440 CSS pixels. | `document.documentElement.scrollWidth` never exceeds the configured viewport width. Report page, width and scrollWidth for every violation. |
| UAT-HERO-01 | Inspect the home headline at those five widths and 1000px. | Its scrollWidth is at most its clientWidth and the entire bounding rectangle stays within the viewport. |
| UAT-STATUS-01 | Compare the home preview line, milestone summary, cards and feature badges against Downloads and Roadmap. | The release rule below holds for every badge. |

### Release rule

Use the target's versioned compiler archive and documentation build label.
The downloadable developer preview is available today. Its status line
must show that version and one available badge. It cannot also say planned.
“Available today” means included in this build, independently of the older
release on main. Read milestone IDs and states from the target roadmap
headings. Every milestone card must match its heading, including planned
work, and the stated available range must match the available milestones.
Check badge styling against its text. Present-tense feature claims such
as “Opaque types today” are available features. A roadmap proposal marked
planned does not turn the preview itself into a planned release.

### Interpretation and gates

All three layout, headline and release checks block on any failure.
The same applies to every other unexpected failure. Only the exact
symptoms in `known-failures.json` are non-blocking. Keep them as failures
in both reports so reviewers can track existing defects without masking
a different error in the same journey. A pass for a listed symptom produces
a cleanup warning. Remove the entry when the fix lands.

Language checks are regression tests. The English scan uses Spanish guide
phrases and common Spanish words. Review new prose and translations by
hand, especially when testing a deployment with different guide revisions.
Run `node --test site/uat/rules.test.mjs` to exercise the failure policy
and detection rules without a browser.
