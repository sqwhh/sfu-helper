# SFU Helper

SFU Helper is an unofficial Chrome extension for Simon Fraser University students. Compare course offerings and instructors on CourSys, plan future terms, and track your credits and GPA from the same browser.

**[Install SFU Helper from the Chrome Web Store](https://chromewebstore.google.com/detail/sfu-helper/oefbeohhgmaikofgkcomndfgpiolbinn)**

## What you can do

| Where | What SFU Helper adds |
| --- | --- |
| **CourSys** | Compare Rate My Professors ratings, see teaching history, and plot seat capacity by semester for several campuses at once. Sort listings or hide courses you have already taken. |
| **SFU Academic Calendar and Course Outlines** | Review prerequisites, past offerings, and program progress based on your saved courses. |
| **goSFU and mySchedule** | Import course history, open room links, and share a schedule with enrolment stats. |
| **Course Planner** | Plan terms, record grades, track credits and GPA, and copy a term's grades as an image. |
| **Crowdmark** | Download assignment work as a PDF or save a course's work as a ZIP. |

## Get started

1. Install the extension and refresh any SFU tabs you already have open. Pin **SFU Helper** from Chrome's Extensions menu for quick access.
2. Open CourSys and select the **R** beside a course to open its course card in Chrome's side panel. Select another **R** to switch courses without closing the panel. In **Seat capacity by semester**, choose the campuses you want to compare. Select a semester to see its section limits.
3. Open **Course Planner** from the toolbar menu. Sign in to goSFU to import your history, or add courses and grades manually. Open an SFU Academic Calendar program page to view your progress.
4. Open **Settings → Pages** to choose where the extension runs. Use **Export settings** and **Export courses** to back up your preferences and academic data.

### Install from source

1. Clone this repository or download and extract it using **Code → Download ZIP**.
2. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the repository's `extension/` directory, which contains `manifest.json`.
4. Refresh the site tabs where you want to use SFU Helper.

To update an unpacked installation, replace the files in the same directory, click **Reload** for SFU Helper in `chrome://extensions`, and refresh your tabs. Keeping the same directory preserves the extension ID and its saved data in that Chrome profile.

## Development

Use Node.js 24, npm, and the `zip` and `unzip` commands.

```sh
npm ci
npx playwright install chromium
npm run dev
```

The dev launcher opens Chromium with the extension, keeps its test profile in `.dev-profile`, and rebuilds the extension on source edits. Refresh the site tab after a reload to pick up content script changes. Add `--no-sites` to skip opening the test sites or `--fresh-profile` to start with a temporary profile.

| Command | Result |
| --- | --- |
| `npm run lint` | Check JavaScript syntax. |
| `npm run typecheck` | Check shared TypeScript contracts and rating helpers. |
| `npm test` | Run offline unit and integration tests. |
| `npm run test:browser` | Run browser regression tests against fixtures. The Crowdmark tests use Poppler's `pdfinfo` and `pdftoppm`. |
| `npm run test:e2e` | Test the unpacked extension in Chromium. |
| `npm run test:all` | Run all three test suites and save reports to `dist/test-results`. |
| `npm run build:dev` | Build an unpacked extension with source maps in `dist/development`. |
| `npm run build` | Build the production extension in `dist/extension` and package `dist/sfu-helper-<version>.zip`. |

### Release

Use a Git tag that matches the version in [the extension manifest](extension/manifest.json), prefixed with `v`. The [release workflow](.github/workflows/chrome-web-store.yml) checks the build and saves the ZIP as an artifact. Review the artifact before manually uploading it to the Chrome Web Store.

## Data and support

In **Settings → Advanced / Maintenance**, use **Delete academic data** to remove saved grades, course history, and imported Academic Requirements from this Chrome profile. The **Debug** and **Performance** controls provide structured events and aggregate counters for troubleshooting.

[Changelog](CHANGELOG.md) · [Architecture and permissions](docs/architecture.md) · [Verification checklist](docs/refactoring.md) · [Third-party notices](docs/third-party.md)
