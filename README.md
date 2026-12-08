# SFU Helper

SFU Helper is an unofficial Chrome extension for Simon Fraser University students. It adds course and instructor information to SFU pages, helps you plan terms and track your GPA, and includes tools for saving schedules and Crowdmark work.

## When to use it

| Where | What SFU Helper adds |
| --- | --- |
| CourSys | Instructor ratings, course insights, sorting, and an option to hide courses you have already taken |
| SFU Academic Calendar and Course Outlines | Course prerequisites, program progress, and past course offerings |
| goSFU and mySchedule | Course history import, room links, and shareable schedule or enrolment stats |
| Course Planner | Term planning, completed courses, credits, GPA, and grade cards |
| Crowdmark | PDF downloads for individual work and ZIP downloads for a course |

## Install in Chrome

Install [SFU Helper from the Chrome Web Store](https://chromewebstore.google.com/detail/sfu-helper/oefbeohhgmaikofgkcomndfgpiolbinn). To install from this repository, follow the steps below.

1. Select **Code → Download ZIP** on this repository and extract the ZIP to a folder you plan to keep.
2. Open `chrome://extensions` in Chrome and turn on **Developer mode**.
3. Click **Load unpacked** and select the `extension/` folder from the extracted ZIP. It contains the file `manifest.json`.
4. Open or refresh a supported SFU page. Use Chrome’s **Extensions** menu to pin **SFU Helper** to the toolbar if you want it handy.

[Chrome installation instructions](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)

## User guide

- **Browse courses.** Open CourSys and look for the instructor badges beside course listings. Use the SFU Helper toolbar button to change how ratings are displayed or hide completed courses.
- **Plan a term.** Open **Course planner** from the toolbar menu to add courses, enter grades, and review credits and GPA. Sign in to goSFU to import your course history.
- **Check requirements.** Open a program page in the SFU Academic Calendar to review progress based on your saved courses. Confirm graduation and enrolment requirements with SFU.
- **Share a schedule or term grades.** Use **Copy schedule & stats** in mySchedule or **Copy grades** next to a term in Course Planner.
- **Save Crowdmark work.** Sign in to Crowdmark and use the PDF button on an assignment. Use the course download button to save a ZIP, then leave that tab on Crowdmark until the download finishes.
- **Change preferences or back up your data.** Open **Settings** from the toolbar menu. Use **Pages** to choose where the extension runs, and **Export settings** or **Export courses** to save a backup.

## Update an existing installation

Download and extract the new ZIP. Replace the files in the `extension/` folder Chrome already uses, click **Reload** on the SFU Helper card at `chrome://extensions`, and refresh your SFU tabs. Keep the same installation folder to retain your saved settings and course history.

## Develop and build

Use Node.js 24, npm, and the `zip` and `unzip` commands. Install development dependencies with `npm ci`.

| Command | Result |
| --- | --- |
| `npm run dev` | Open Chromium with SFU Helper, restore the testing profile, and rebuild and reload on source edits |
| `npm run build:dev` | Build the unpacked development extension in `dist/development` with JavaScript source maps |
| `npm run lint` | JavaScript syntax checks |
| `npm run typecheck` | Strict checks for the shared TypeScript contracts and typed rating helpers |
| `npm test` | Offline unit and integration suite |
| `npx playwright install chromium` | Chromium for local browser tests |
| `npm run test:browser` | Browser regression suite with synthetic pages and offline fixtures |
| `npm run test:e2e` | Test the unpacked extension in Chromium |
| `npm run test:all` | Run all three suites and save reports in `dist/test-results` |
| `node scripts/backtest-instructors.cjs COURSE.json` | Evaluate instructor forecasts using saved public CourSys offering data |
| `npm run build` | Minified extension in `dist/extension` and `dist/sfu-helper-<version>.zip` |

Run `npx playwright install chromium` once if Chromium is missing. The Crowdmark browser suite also uses Poppler’s `pdfinfo` and `pdftoppm` to inspect generated PDFs. Then run `npm run dev`. It opens the SFU test tabs and keeps the session in `.dev-profile`. The launcher uses the previous unpacked installation directory when it exists so Chrome retains the same extension ID and test data. Source edits rebuild and reload SFU Helper. Refresh the site tab after a reload to pick up changed content scripts.

Use `npm run dev -- --no-sites` to start without opening the test sites, or add `--fresh-profile` for a temporary profile. If you prefer to load the build manually, run `npm run build:dev` and select `dist/development` in Chrome's **Load unpacked** dialog.

The manifest is the version source. CI checks the production build and retains its ZIP. A published stable GitHub Release such as `v3.18.32` must use a tag that matches the manifest version; publishing that release submits its checked ZIP to the Chrome Web Store for review. The `Chrome Web Store release` workflow also supports manual deployment of an existing stable release tag for recovery.

If another GitHub Actions workflow creates GitHub Releases, it must publish them with a GitHub App token or personal access token for the `release: published` workflow to run. Releases created with the built-in `GITHUB_TOKEN` do not start a second workflow run. Keep production deployment tied to publishing a stable GitHub Release; do not trigger it from tag creation.

## Data and diagnostics

Use **Settings → Advanced / Maintenance → Delete academic data** to remove saved grades, course history, and imported Academic Requirements from this Chrome profile. **Export courses** creates a separate backup file. Debug reports contain structured event names and aggregate counters. Choose **Debug** or **Performance** in Advanced / Maintenance when investigating an issue.

See [architecture and permissions](docs/architecture.md), [refactoring checklist and verification](docs/refactoring.md), [third-party notices](docs/third-party.md), and the [changelog](CHANGELOG.md).
