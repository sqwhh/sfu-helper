# Changelog

## 3.18.34

- Click **R** to open a course in Chrome’s side panel. Select another course to update the panel while keeping the toolbar popup compact.
- Choose a Card layout preset, reorder sections, and control instructor charts and reviews independently.
- Filter reviews by subject or course, group them by semester or course, and jump from a chart to matching reviews.
- Explore the expanded prerequisite tree and check course eligibility. Save courses to the watchlist and see CourSys waitlist counts.
- Improve narrow layouts and dark mode across the popup, settings and planner. Keep selected chart points visible and prevent clipped text in copied PNGs.

## 3.18.33

- Show offline AI summaries of RateMyProfessors reviews in the current instructor card, with course and instructor views, review counts, mixed opinions and teaching characteristics.
- Load compressed review data on demand and cache recent lookups.
- Add semester planning to Course R, campus capacity comparisons, and updated PNG exports.
- Refresh the extension at development startup and isolate concurrent builds.
- Build a Chrome Web Store ZIP for manual submission when a release tag is pushed.

## 3.18.32

- Add a semester difficulty estimate to mySchedule. It uses checked courses, credits, weekly class time, course statistics, and the difficulty ratings of selected instructors.
- Copy individual Course R panels as PNGs with the course, semester, current selections, and SFU Helper branding.
- Recognize seasonal offering cycles of up to four years and prioritize published CourSys offerings.
- Round the SFU Helper icon corners and link directly from the CourseDiggers heading.

## 3.18.31

- Restore `npm run dev` for launching Chromium, opening the SFU test tabs, and reloading the unpacked extension after source edits. Use `npm run build:dev` for a build with JavaScript source maps.
- Move shared public rating and course-summary caches to bounded IndexedDB storage. Keep authenticated CourSys bridge results in the originating tab.
- Select the page's site handler before scanning and keep the goSFU MAIN-world bridge on a fixed course-history action.
- Verify the IndexedDB upgrade, cache persistence, synthetic goSFU import, and Crowdmark downloads in Chromium.

## 3.18.30

- Move academic records, Academic Requirements, and course-linked caches into private extension IndexedDB. Migrate the old extension and website settings formats and add an academic-data deletion control.
- Replace the background fetch proxy with authorized operations for public ratings and course resources. Protect diagnostic exports with field allowlists, expiry, and logging modes.
- Validate rating inputs and GraphQL results. Add request coalescing, deadlines, cooldowns, and a bounded public cache.
- Load Dark Reader on demand and avoid copying full PDF buffers when adding them to Crowdmark course ZIPs.
- Add offline regression tests, strict TypeScript contracts, production packaging, and CI release artifacts.
