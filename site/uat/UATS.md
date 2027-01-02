# Cork website acceptance tests

Use Node.js 24 and a clean Chromium profile. From the repository root run
`npm ci --ignore-scripts` and set `CHROMIUM` to a Chromium executable, or
install the pinned browser with `npx playwright-core install --only-shell chromium`.

- For the candidate, run `node site/build.mjs` then `npm run uat`. With no
  `BASE_URL` the runner serves only `dist/` on a temporary loopback port.
  Local interactions and the general sweep use an empty experiment script.
  UAT-HERO-02 always runs the published script, including on loopback.
- For a packed release, `npm run release:pack` has already built `dist/` with the
  release files. Run `npm run uat` on it without building again.
- For a deployed site, run `BASE_URL=https://corklang.dev npm run uat`.
  Use a public HTTP(S) site root, including any path prefix, without
  credentials, query or fragment. Clipboard tests need HTTPS or loopback.
  Deployed scripts run normally outside the controlled hero checks.
  Only test trusted sites.
- Review `uat-report/report.md`, `report.json` and `screenshots/` together.
  Save these files before the next run, which deletes them. The build label
  comes from the target's documentation. The runner revision identifies the
  test checkout.

## Scope

The bench catches realistic regressions, such as overflow, clipping, covered
or squashed text, broken links and untranslated copy. It does not defend
against a page that deliberately hides text from the checks. Examples outside
its scope are `opacity:0` on part of a headline and a root `overflow:hidden`
that stops readers scrolling. The screenshot review below covers appearance
that the checks do not measure.

## Visual review before publish

Before any corklang.dev publish, a reviewer must look at the UAT run’s
screenshots at both desktop and mobile widths. Check wrapping, clipped
controls, overlays and legibility. Scroll a page at each width. Attach the UAT report to the publish
request. Code review alone is not enough.

## Journeys

Use 360 × 800 with touch and 768, 1024, 1280 and 1440 CSS pixels
wide with a 900px height. Run the interactions and the content sweep at
all five sizes. The drawer dismissal journey applies only to the touch
viewport. Open the playground catalog, top navigation and chapter menu
independently as their controls appear.

Start at home and follow internal links recursively, including docs,
library, source viewers and the standalone playground. Include every
HTML file in a local build, even an unlinked one. Load each HTML destination
in five monitored pages in parallel so startup scripts see the correct
viewport. Collect links from every width into one queue, again after the top
menu or the playground catalog opens. Probe non-HTML
destinations and the direct recipes status once at 1440px. Keep collecting
failures after an individual check fails.

| ID | User journey and steps | Expected result |
| --- | --- | --- |
| UAT-HOME-01 | As a new visitor, open home, read the headline, detect the preview error and apply the fix. | The hero and start link are visible. The checker identifies the missing Printer dependency, then the test passes. |
| UAT-NAV-01 | As a reader, inspect the top nav and sidebar on every docs and library page. On mobile open the main menu, dismiss it with Esc and expand the chapter menu. | Docs, Prompts, Library, Playground and Downloads lead to their sections. Both chapter menus contain the section’s chapters and mark the current page. The standalone starter instructions have no chapter entry. Only the Spanish guide replaces the English chapter with its translation. |
| UAT-SEARCH-01 | Open search, enter “round money”, inspect results and press Esc. If the field clears and search remains open, press Esc once more. | Number.to_cents appears first with its library link. The dialog closes in at most two presses. |
| UAT-COPY-01 | Copy the home example, an editable agent prompt and playground code. Read the clipboard after each click. | Each copy exactly matches the corresponding code or field value. |
| UAT-PLAY-01 | Load First program from Examples, click Check and then Run. | The editor shows the selected sample with English instructions. Check passes and Output shows 42. |
| UAT-PLAY-02 | Replace the example with a compact main returning 42, click Format, then Reset. | Format rewrites the code and reports success. Reset restores the original source and clears the edited state. |
| UAT-PLAY-03 | Follow a Try next chip, then choose Try a program from From the guides. | Each selection changes the title and source. The displayed instructions, summary and chips stay in English. The guide lesson has the right category and runs to 42 with a passing test. |
| UAT-MOBILE-01 | On mobile open the playground drawer. Close via the shade, Esc, close button and sample selection, reopening between attempts. Click in the editor. | The drawer and shade open together. Both disappear each time, the toggle collapses, header and main are no longer inert and the editor receives focus. |
| UAT-LANG-01 | As an English reader, inspect the rendered text after scripts load, including the playground catalog, instructions, summaries and chips. | English pages declare English and contain no Spanish guide headings or prose. Explicit links to the translation, source code and the separate lesson check below are excluded. |
| UAT-LANG-02 | In the English playground inspect the actual From the guides buttons up to the Library heading. | The English lesson is present. “Prueba un programa” must be absent even when the Spanish deep link still works. |
| UAT-LANG-03 | Switch Get started to Español and read from Primeros pasos to Para continuar, including the download instructions, lists and table. | The whole article is marked Spanish and its prose matches the hand-maintained Spanish guide. Generated download text is Spanish. Shared site chrome, code and literal control names such as Run keep their original labels. |
| UAT-LINKS-01 | Follow every same-origin anchor and Markdown alternate, including downloads. Resolve relative URLs, drop fragments and deduplicate destinations. | Each URL returns HTTP 200 directly. Log the referring page and bad destination. The recipes route has its own check even if unlinked. |
| UAT-LINKS-02 | Request `examples/recipes/` under the site root directly. | HTTP 200, including when there is no menu link. |
| UAT-DOWNLOAD-01 | Open Downloads from the main menu and click the compiler archive. | The browser saves a nonempty archive with the advertised versioned filename. |
| UAT-CONSOLE-01 | Watch the browser console and uncaught exceptions throughout the sweep and interactions. | No uncaught exceptions or console errors except the Mida resource notes below. The separate HTTP probes do not count as page interactions. |
| UAT-LAYOUT-01 | Read every page at 360, 768, 1024, 1280 and 1440 CSS pixels. | `document.documentElement.scrollWidth` never exceeds the configured viewport width. Report page, width and scrollWidth for every violation. |
| UAT-HERO-01 | Read the original home headline without the experiment at those five widths and 1000px. | The page and headline fit at all six widths under the hero rule below. |
| UAT-HERO-02 | Open home with the published Mida script at each of the six widths. Wait for a variant and record the displayed text. | Record script presence and request separately from the variant. The observed headline and page fit. An unchanged headline is reported as “variant not observed”. |
| UAT-HERO-03 | At each of the six widths, substitute the three texts below into the home h1 without Mida. | The headline and page fit for every substitution. |
| UAT-STATUS-01 | Compare the home preview line, milestone summary, cards and feature badges against Downloads and Roadmap. | The release rule below holds for every badge. |

### Hero rule

Load home at 360, 768, 1000, 1024, 1280 and 1440 CSS pixels. Use a touch
phone at 360. Wait for
the anti-flicker mask to clear and fonts to load. Apply the same checks
to the original, published and substituted headlines.

- The document scrollWidth must fit the viewport width. The h1 scrollWidth
  must fit its clientWidth. A headline collapsed to 1px or less in either
  dimension fails, as does a rendered width below 10% of the layout width.
- Both horizontal edges of the h1 must stay inside the viewport. All four
  edges must stay inside its parent.
- The h1 must start at or below the top of the document. Wrapped lines may
  extend below the fold when readers can scroll to them normally.
- Use a text range for each text node. Check every line fragment with
  a 20-column grid across its in-viewport width and nine rows from 10%
  to 90% of its height. This leaves room for font metrics that extend
  beyond the first and last line. Scroll below-fold samples into view.
  The topmost hit at every point must be the h1 or one of its descendants.
  The h1 and its ancestors must be displayed, visible and above zero opacity.
- Temporarily enable pointer events on the page, including decorative
  overlays. This lets a non-interactive headline pass and flags a cover
  even when clicks normally pass through it. Treat a foreground box as
  a potential obstruction even if transparent. Review the screenshot
  to judge its appearance. Restore pointer handling and scroll position
  before capturing the screenshot.
- Compare the rendered text area with the same ranges measured without
  transforms. Require at least 95% of the untransformed area so squashed
  text cannot pass just because its smaller rectangle is hit-testable.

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
The summary must state that range, for example “M0 through M5 are available”.
A summary without one fails. Count only the cards and badges a reader can see.
Check badge styling against its text. Present-tense feature claims such
as “Opaque types today” are available features. A roadmap proposal marked
planned does not turn the preview itself into a planned release.

### Interpretation and gates

The PR job tests the built candidate. The manual job tests the deployed
target. Both exit 1 for any unexpected failure and 0 when all failures
are known. Known failures stay visible in Markdown and JSON.

Each entry in `known-failures.json` can match once per UAT ID, pathname
relative to the configured site root and listed viewport width. The only
known failure is the exact HTTP 404 diagnostic for the recipes probe. A page
that links to the missing recipes route fails UAT-LINKS-01 and blocks.
Every hero failure blocks.

A changed or additional symptom blocks even within a known journey.
A missing symptom produces a cleanup warning per width, including partial fixes.
Check the target revision before removing a pin. A deployment can differ
from develop. A fully fixed journey is marked “unexpected pass”.

The English scan reads body innerText after load, playground rendering
and two animation frames. On compact docs pages, scan with the chapter
menu expanded so the summary and links are rendered. Wherever the top menu
or the playground catalog collapses, scan again with it open, then close it.
Repeat the scan after each lesson selection in UAT-PLAY-01 and UAT-PLAY-03. Match consecutive three-word phrases and
short labels from the maintained Spanish guide, the generated downloads
and the playground's Spanish copy, plus common Spanish words. Review new prose
and translations by hand, especially when testing a deployment with
different guide revisions.
Run `node --test site/uat/rules.test.mjs` to exercise the failure policy
and detection rules without a browser. Run
`node --test site/uat/rendered.test.mjs` for the Chromium fixtures.
