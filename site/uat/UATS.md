# Cork website acceptance tests

Use Node.js 24 and a clean Chromium profile. From the repository root run
`npm ci --ignore-scripts` and set `CHROMIUM` to a Chromium executable, or
install the pinned browser with `npx playwright-core install --only-shell chromium`.

- For the candidate, run `node site/build.mjs` then `npm run uat`. With no
  `BASE_URL` the runner serves only `dist/` on a temporary loopback port.
  Local interactions and the general sweep use an empty experiment script.
  UAT-HERO-02 always runs the published script, including on loopback.
- For a deployed site, run `BASE_URL=https://corklang.dev npm run uat`.
  Use a public HTTP(S) site root, including any path prefix, without
  credentials, query or fragment. Clipboard tests need HTTPS or loopback.
  Deployed scripts run normally outside the controlled hero checks.
  Only test trusted sites.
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
| UAT-SEARCH-01 | Open search, enter “round money”, inspect results and press Esc. If the field clears and search remains open, press Esc once more. | Number.to_cents appears first with its library link. The dialog closes in at most two presses. |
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
| UAT-CONSOLE-01 | Watch the browser console and uncaught exceptions throughout the sweep and interactions. | No uncaught exceptions or console errors except the Mida resource notes below. The separate HTTP probes do not count as page interactions. |
| UAT-LAYOUT-01 | Read every page at 360, 768, 1024, 1280 and 1440 CSS pixels. | `document.documentElement.scrollWidth` never exceeds the configured viewport width. Report page, width and scrollWidth for every violation. |
| UAT-HERO-01 | Read the original home headline without the experiment at those five widths and 1000px. | The page and headline fit at all six widths under the hero rule below. |
| UAT-HERO-02 | Open home with the published Mida script at each of the six widths. Wait for a variant and record the displayed text. | The observed headline and page fit. An unchanged headline is reported as “variant not observed”. |
| UAT-HERO-03 | At each of the six widths, substitute the three texts below into the home h1 without Mida. | The headline and page fit for every substitution. |
| UAT-STATUS-01 | Compare the home preview line, milestone summary, cards and feature badges against Downloads and Roadmap. | The release rule below holds for every badge. |

### Hero rule

Load home at 360, 768, 1000, 1024, 1280 and 1440 CSS pixels. Wait for
the anti-flicker mask to clear and fonts to load. Check the document
scrollWidth against the viewport, the h1 scrollWidth against its nonzero
clientWidth and all four h1 edges against both its parent and the viewport.
Save one screenshot per width for the baseline, the published experiment
and each individual substitution.

The controlled browser context suppresses the optimizer on both targets.
It measures the original headline and then sets only the h1 text to each
of these strings in turn.

- A strict language for cheeky agents
- A strict language for cheeky agents who need to check every change before sharing their work with the team.
- SupercalifragilisticexpialidociousSupercalifragilisticexpialidocious

The published check uses a separate context with no request interception.
Wait up to three seconds after the mask clears for text to differ from the
controlled headline at that width. A slow or unavailable service or a
control assignment can leave the original text in place. Measure it anyway.
A change in text alone cannot identify a specific experiment assignment.

### Search and console rules

Search help says “Esc Close”. Chromium handles Esc in a populated search
input by clearing it first. Allow a second real key press only after the
query clears. An unchanged query in an open dialog or a dialog still open
after the second press fails.

Report “Mida unavailable” with a count for browser resource errors from
the external HTTPS origins `api-us.mida.so` and `cdn.mida.so` only.
These cover HTTP 403, 408, 429 and 5xx responses and Chromium network
failures such as connection refusal, DNS failure or client blocking.
Mida script errors, explicit console errors, uncaught exceptions, other
HTTP errors and errors from the site or other providers still block.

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

The PR job tests the built candidate. The manual job tests the deployed
target. Both exit 1 for any unexpected failure and 0 when all failures
are known. The existing English lesson leak, recipes 404, preview badge
contradiction, stale milestone range and measured hero overflows on
develop remain failures in Markdown and JSON. This keeps the PR check
useful while those defects await separate fixes.

Each entry in `known-failures.json` can match once per UAT ID, pathname
and listed viewport width. Match the symptom as follows.

- Hero checks require the exact observed headline and the complete set of
  overflow kinds, including which edges cross the viewport or container.
  Report the pixel measurements for review. Font metrics can change them
  without changing the symptom. A zero-width h1 is a separate defect.
- The preview contradiction requires both recorded badge labels and styles.
  The milestone discrepancy requires the stated range and the exact set of
  available roadmap milestones. Surrounding prose and link labels can vary.
  Version checks run independently.
- The Spanish lesson and recipes 404 require the exact diagnostic message.

A changed or additional symptom blocks even within a known journey.
A missing symptom produces a cleanup warning per width, including partial fixes.
Check the target revision before removing a pin. A deployment can differ
from develop. A fully fixed journey is marked “unexpected pass”.

Language checks are regression tests. The English scan uses Spanish guide
phrases and common Spanish words. Review new prose and translations by
hand, especially when testing a deployment with different guide revisions.
Run `node --test site/uat/rules.test.mjs` to exercise the failure policy
and detection rules without a browser.
