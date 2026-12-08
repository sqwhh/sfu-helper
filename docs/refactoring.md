# Refactoring checklist and verification

The original baseline was `4c8d8ce` (3.18.29). The current release candidate is 3.18.31.

| Workstream | Verified result | Remaining work |
| --- | --- | --- |
| P0.1 Academic storage | Private IndexedDB, scoped content-script views, and deletion. Tests cover website-only migration, GPA, restart, and deletion. An in-place Chromium upgrade from 3.18.29 to 3.18.31 preserved synthetic grades, requirements, and preferences after Reload while removing the old local academic records. | Confirm upgraded installations against live PeopleSoft flows. Other website origins still require a subsequent visit for cleanup. |
| P0.2 Diagnostics | Mode controls, structured field filtering before runtime transport and export, legacy-log removal, and retention. | Exercise debug exports interactively across more provider failure modes. |
| P0.3 Runtime authorization | One worker registry, exact feature/provider paths, fixed GraphQL operations, stricter Crowdmark and DataTables boundaries. | Validate provider redirects and signed image hosts against production traffic. |
| P1.1 TTL and refresh | Raw API response TTLs, bounded caches, correct GET and POST bypass, rate-limit handling, and stale-write protection. Manual invalidation reaches open feature tabs. | Browser tests do not measure controlled cold/warm HTTP latency. |
| P1.2 Rating handling | Missing ratings stay missing, RMP uses 1–5, and valid numeric zero stays available for non-star metrics. Tests cover null, empty, malformed, and out-of-range values. | Check more stored ranking formats and provider response variants. |
| P1.3 Permissions | Removed redundant host entries and documented retained access. | SFU-wide appearance and the shared Crowdmark asset domains still need their existing match scopes. |
| P1.4 Testing | Offline fixture-based Chromium tests plus request manager, prerequisites, program requirements, diagnostics, and PDF/ZIP unit tests. | Expand the fixture coverage for inherited PeopleSoft views and Crowdmark scans with annotations. |
| P2.1 Content modules | Extracted messaging/HTTP, rating, logging, settings and API rules. Removed duplicate goSFU loading, scoped Calendar program modules and CourSys outline history, and select site-specific scanning before traversing the page. | The main site controller still owns most rendering and DOM extraction. Site-specific controller entry points and full feature-gated loading remain incomplete. |
| P2.2 Requests | Cross-caller coalescing, queue, deadlines, priority, bounded retry and provider cooldown for worker API operations. | Existing page-owned DataTables, catalog hydration, appearance fetches and export downloads still have separate request paths. |
| P2.3 Persistent cache | Bounded public HTTP and derived IndexedDB stores with expiry, structure checks, and manual invalidation. Chromium covers the schema upgrade, restart, and rejection of stale and authenticated results. | Measure cold and warm cache latency on representative provider responses. |
| P2.4 Observation and appearance | Ignore self-generated mutations, disconnect table observation on page hide, reduce watchdog coverage and lazily load Dark Reader. | Measure mutation frequency and enable-time paint behavior across supported sites. |
| P2.5 Export memory | Add PDF Blobs directly to ZIPs, checksum by stream, use native byte encoding when available, and clean temporary pages on startup. | ZIP still assembles its entries in memory. Measure peak memory and export time for representative annotated scans. |
| P3.1 TypeScript | Added strict contracts and type checking for rating helpers. | Remaining modules use JavaScript. The contracts do not typecheck all runtime call sites. |
| P3.2 Build and release | Added development and production builds, source maps for development, manifest validation, CI, and ZIP artifacts. Loaded the extracted ZIP in Chromium. | CI on GitHub and acceptance by the Chrome Web Store were outside the local run. |
| P3.3 Documentation | Updated usage, architecture, permissions, privacy, release instructions, and dependency inventory. | Upstream data and icon provenance could not be established from the checkout. |

## Verification

- JavaScript syntax and strict type checks passed.
- The 11 checks added during the refactor are included in the restored development regression suite.
- The seven installed-extension checks cover popup settings, migration and deletion, IndexedDB upgrade and restart, synthetic goSFU import, and offline Crowdmark export. The separate browser regression suite exercises additional planner, course, appearance, export, and sharing cases.
- The ZIP passed `unzip -tq`. The manifest loaded successfully in Chromium. No upload or version tag was created.

## Performance

The following comparison is from the 3.18.30 release.

Seven measured navigations per build in headless Chromium, after one warm-up navigation. Both builds used the same local CourSys fixture and default preferences. `scripts/benchmark.cjs` records time until the first course control appears, Chrome renderer metrics at that point, and application file sizes.

| Measurement | 3.18.29 source | 3.18.30 production |
| --- | ---: | ---: |
| Median first course control | 76.7 ms | 74.8 ms |
| Median renderer JavaScript time | 3.9 ms | 2.8 ms |
| Median renderer task time | 73.5 ms | 71.2 ms |
| Median renderer JS heap at first control | 4,146.2 KiB | 4,519.6 KiB |
| Uncompressed extension files | 4,297,350 bytes | 3,865,678 bytes |
| Dark Reader vendor bytes listed for eager injection | 326,940 bytes | 0 bytes |

This is a single-page local benchmark. It includes renderer work beyond the extension and compares the original distributable source with the new minified build. The timings varied between runs. The final run used about 9% more renderer heap at the measurement point, so it does not establish a memory improvement. It does not measure background worker memory, sustained CPU, observer counts, online request latency or hit rate, enabled Dark Mode time, or Crowdmark generation time and peak memory. Cross-caller coalescing, cache expiry, rate limits and invalidation were verified with controlled network responses.

### 3.18.31 follow-up

Seven measured navigations per production build against the same CourSys fixture. This run shows little change in first-control latency. It does not measure cache hits or signed-in traffic.

| Measurement | 3.18.30 | 3.18.31 |
| --- | ---: | ---: |
| Median first course control | 80.4 ms | 80.0 ms |
| Median renderer JavaScript time | 2.9 ms | 3.0 ms |
| Median renderer task time | 73.6 ms | 72.9 ms |
| Median renderer JS heap at first control | 4,531.8 KiB | 4,516.8 KiB |
| Uncompressed extension files | 3,865,678 bytes | 3,870,097 bytes |

## Restored development test suites

The historical development suite was missing from the release branch when the refactor began. Its fixtures and assertions now run alongside the new tests. Unit and browser fixtures use the current runtime message contracts. The previous unrestricted proxy, credential policy, and diagnostic format were replaced in the relevant assertions by checks of the current worker behavior.

The restored run contains 298 unit and integration tests, 62 browser regression checks, and seven installed-extension tests. The optional room-link check using a manually supplied mySchedule snapshot is skipped by default.

Run `npm test` for the offline unit and integration suite, `npm run test:browser` for browser regressions, or `npm run test:e2e` for the installed extension. `npm run test:all` writes a JSON summary and JUnit reports to `dist/test-results`. Set `SFU_TEST_REPORT_DIR` to override the report directory.

## Development branch comparison

The `extension/` trees at `development` and the pre-refactor `origin/main` baseline `4c8d8ce` matched exactly. The missing files belonged to development and release tooling. The restored pieces are the Chromium launcher, regression suites, instructor forecast backtest, and Git ignore rules for local profiles, reports, credentials, and exported academic data. The release build again checks that the tag matches the manifest version.

The historical feature guides and manual test matrix are still available in `development:docs/`. The previous Chrome Web Store upload guide describes an older automation. The current workflow produces an archive for manual upload, as specified in the refactoring request.

The remaining product work is listed in the table above. In particular, site controllers still share the large content entry point, TypeScript checks cover a small part of the extension, and the export memory and live authenticated-provider checks still need measurements.

## File inventory

| Area | Modified files |
| --- | --- |
| Packaging and entry points | `extension/manifest.json`, `extension/background.js`, `extension/content.js`, `extension/popup.html`, `extension/settings.html`, `extension/taken-courses.html` |
| Appearance and site integration | `extension/appearance/sfu-dark-boot.js`, `extension/appearance/sfu-dark-reader.js`, `extension/sites/coursys-datatables-bridge.js`, `extension/sites/coursys-taken-start.js`, `extension/sites/gosfu-course-history-main.js` |
| Academic and course features | `extension/modules/academic-requirements.js`, `extension/modules/outline-history.js`, `extension/modules/program-progress.js`, `extension/modules/program-units.js` |
| Crowdmark | `extension/crowdmark/crowdmark-background.js`, `extension/crowdmark/crowdmark-course-background.js`, `extension/crowdmark/crowdmark-export-core.js`, `extension/crowdmark/crowdmark-pdf.js`, `extension/crowdmark/crowdmark.js` |
| Extension UI | `extension/ui/popup.js`, `extension/ui/settings.js`, `extension/ui/taken-courses.js` |
| Project and CI | `README.md`, `.github/tests/extension.test.cjs`, `.github/workflows/extension-checks.yml`, `.github/workflows/chrome-web-store.yml` |

| Area | Added files |
| --- | --- |
| Runtime libraries | `extension/core/academic-store.js`, `extension/core/api-operations.js`, `extension/core/content-http.js`, `extension/core/derived-cache.js`, `extension/core/diagnostics.js`, `extension/core/public-cache.js`, `extension/core/ratings.js`, `extension/core/request-manager.js`, `extension/core/settings-storage.js`, `extension/core/site-context.js` |
| Build and tests | `.gitignore`, `package.json`, `package-lock.json`, `tsconfig.json`, `src/contracts.ts`, `scripts/build.mjs`, `scripts/benchmark.cjs`, `scripts/check-syntax.mjs`, `tests/core.test.cjs`, `tests/fixtures/coursys.html`, `tests/fixtures/myschedule.html`, `tests/fixtures/gosfu-history.html`, `tests/fixtures/crowdmark-assessment.html`, `tests/fixtures/crowdmark-course.html` |
| Documentation | `CHANGELOG.md`, `docs/architecture.md`, `docs/refactoring.md`, `docs/third-party.md` |

The refactor removed no tracked files. Build outputs are generated under `dist/`.
