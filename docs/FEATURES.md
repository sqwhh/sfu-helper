# SFU Helper — features and release history

SFU Helper is a Chrome extension focused on the student workflows that are useful directly on SFU pages: professor ratings, course insights, fast CourSys sorting, taken-course hiding, course-history import, GPA tracking, and a lightweight Course Planner.

## What changed in 3.18.7

- mySchedule instructor statistics and names now share one line, with statistics first and the instructor name after them. Rating, score and warning badges stay together. The same name-last order applies to the alternative display mode.

## What changed in 3.18.6

- Moved **Copy schedule & stats** into the existing **Print / Share** action row, using mySchedule's native flat-button style. Removed the helper banner above the course legend.
- Moved each **Copy stats** action beside the selected section's **Enrolled / Wait Listed** status. The compact, neutral outlined control inherits the surrounding text size and works inside native section labels without changing the selection.
- Controls follow schedule rerenders and existing enable settings. Room-map links from 3.18.5 remain included.

## What changed in 3.18.5

- SFU room codes are now clickable on mySchedule, goSFU, CourSys and supported course pages. Each link opens SFU Room Finder in a new tab with that room as the search query, including separate exam rooms.
- Room links use a subtle dotted underline, preserve original text and line breaks, update when schedules change, and follow the existing global/site enable settings. Clicking a room inside mySchedule does not select or pin the class.
- Supports Burnaby, Surrey and Vancouver codes, decimal room numbers and Images Theatre. Exam subdivisions such as GYM_B open the Lorne Davies Complex building because those subdivisions are not individually listed in Room Finder.
- See `ROOM_MAPS_RU.md` for updating and validation notes.

## What changed in 3.18.4

- Refreshed semester-grade PNGs with a clean semester recap, prominent GPA summary, quieter grade badges and aligned course results. SFU Helper branding now matches the Course Planner source.
- Preserved missing grades, GPA units, transfer/repeat/in-progress exclusions and the native Copy grades button styling. Course/schedule cards are unchanged.

## What changed in 3.18.3

- **Copy grades** now uses Course Planner's native secondary button styling instead of the blue mySchedule export override. Font, spacing, rounded corners, focus and light/dark colors follow the existing planner controls.
- Moved the action beside **Add row**, with matching button height. Clipboard behavior and exported image design are unchanged.

## What changed in 3.18.2

- The combined enrollment PNG now arranges compact course cards in three columns, then preserves a color-matched weekly timetable with weekdays and exact meeting intervals, including lecture/tutorial labels when available from mySchedule.
- **Copy schedule & stats** copies the combined overview at 2400px wide. Individual course cards and semester grade cards remain 1600px wide.
- Weekly intervals are read from the course meeting text; reserved seats and waitlisted courses remain clearly identified. Unknown/TBA meeting text is retained in the cards instead of inventing a grid position. The grid represents recurring weekly patterns rather than date-specific exceptions.
- Overlapping classes are placed in separate lanes. Weekend days are included when needed.

## What changed in 3.18.1

- Redesigned enrollment PNG cards with clearer course headings, a restrained course-color accent, aligned section statistics, prominent personal waitlist position, and separate meeting times. Lecture and tutorial rows share one compact course card.
- Preserved mySchedule course colors, source counts, clipboard behavior, and semester-grade calculations. Missing data remains unknown.

## What changed in 3.18.0

- Added one-click **Copy course stats** above the mySchedule Course Legend, and **Copy stats** beside each course. The PNG uses mySchedule's course colors, burgundy headers and section layout. It includes the selected semester, courses, units, enrollment state, lecture/tutorial counts, seats filled/capacity, waitlist count/capacity, personal waitlist position, meeting times and available class details.
- Added **Copy grades** to each nonempty Course Planner semester. The PNG uses the imported/saved grades and the same term GPA and exclusions as the planner. Missing grades and counts remain unknown; planned classes are never counted as enrolled.
- Clipboard writes contain `image/png`, not a text link. Confirmation appears only after the browser completes the write. A preview and PNG download are available; denied clipboard writes retain the download fallback. Added the `clipboardWrite` permission.
- Image contents are drawn locally from explicitly selected fields. No page screenshot, student name, student number, transcript attachment, network upload or message sending is involved.
- See [SHARING_RU.md](SHARING_RU.md) for updating and using the feature.

## What changed in 3.17.6

- All Crowdmark export controls, progress, warnings, completion text and cancellation reasons are English.
- Native unanswered-question blocks are preserved as printable pages, including their question label, prompt and unanswered notice. This also supports works containing only unanswered questions. They are no longer rejected for having no scan image. Marks mode preserves the score; clean mode removes the separate grading indicator.
- Removed the bundled renderer's requestAnimationFrame dependency after image decoding. Decode errors now reject instead of leaving a promise pending. Scan fetches, decoding, DOM cloning, serialization, encoding, runtime requests and export-storage operations have finite deadlines; cancellation releases a stalled step immediately. Progress identifies the current rendering step.
- Embedded scan data is decoded directly into Blob bytes, including MIME parameters and UTF-8 SVGs, so it does not depend on fetch(data:) being allowed by the page CSP.
- A course export starts with a fresh same-tab course navigation before binding its document. This covers starting after Crowdmark's in-app course changes while retaining strict document/URL validation for later messages.
- Regression coverage includes unanswered pages in direct PDFs and course ZIPs, a work with no answered pages, rendering with animation frames disabled, cancellation of a deliberately stalled renderer, a simulated stale sender URL after SPA navigation, and English-only extension UI.

## What changed in 3.17.5

- Whole-course export now navigates the current Crowdmark tab itself. It visits each work in order and returns to the selected course to download the ZIP. No worker tabs, popup windows, frames or page-visibility overrides are used.
- A full-screen progress overlay shows completed, remaining and skipped works, the current work/page, and a warning to leave the tab alone. A trusted click, touch, keypress, wheel gesture, leaving the tab, refresh or unexpected navigation stops the export. The cancelling gesture is intercepted before it can act on the page. Mouse movement alone is ignored.
- Stopping is immediate in the content script and persisted by the background coordinator. Complete works remain available through the overlay's partial-download button; incomplete work is excluded. The Stop button and dismissal work normally after a cancelling gesture.
- A session-backed state machine binds messages to the current tab, document, token, expected URL, work and page order. Extension-owned IndexedDB holds JPEG pages across full document navigations and service-worker restarts. Metadata messages are serialized per tab. Pages are removed after a completed download, dismissal or closing the tab; a later export also prunes orphaned cache records.
- The previous worker-window broker and MAIN-world bootstrap have been removed. No additional extension permissions. Single-work PDF rendering, multiple-choice answer sheets and submitted assignments awaiting grades remain supported.
- Browser regressions use real document navigations and native IndexedDB, with Chrome messaging/session APIs and Crowdmark responses simulated. They verify one current tab, ZIP integrity, input cancellation, partial downloads, refresh and cleanup. No live signed-in user account was accessed.

## What changed in 3.17.4

- Course exports use the active tab of a temporary unfocused popup window instead of an inactive tab in the current window. No selection of the user's tab or focus request is made; closing the export tab also closes its one-tab window.
- An early MAIN-world bootstrap applies only to extension-marked worker documents. Before Crowdmark starts, it removes the marker, exposes a visible document state, and races native animation frames with a timer so occluded-window rendering cannot stall the app's frame callbacks. Each callback fires at most once, respects cancellation and is cleaned up on navigation. Ordinary Crowdmark visits are unchanged.
- Crowdmark's isolated export scripts start at document_end, without waiting for all subresources to finish. Worker ownership, route validation, cancellation and session-backed recovery remain in place.
- Added regression coverage for initialization gated on document visibility and animation frames. That fixture deliberately suppresses native frame callbacks, and the course still exports without manually selecting any worker page. Chrome window APIs are mocked in the test; it is not a live signed-in Crowdmark/macOS test.
- No additional extension permissions.

Implementation references: [Chrome windows API](https://developer.chrome.com/docs/extensions/reference/api/windows), [content script timing and worlds](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts), [Chrome background frame scheduling](https://developer.chrome.com/blog/background_tabs/).

## What changed in 3.17.3

- Mixed quizzes now include multiple-choice scan pages in their original position instead of stopping at the answer sheet. Marked PDFs retain the native answer-key overlays and per-question scores; clean PDFs keep the student's scan and omit those grading overlays.
- Submitted assignments awaiting grades now have a PDF download action in their header. Uploaded image pages are saved in question/page order without entering edit mode. Course ZIP export uses the same support.
- Added Chromium regressions for marked/clean mixed quizzes, submissions awaiting grades, and course ZIPs containing these work types. Test runs can use a local browser via `SFU_TEST_CHROMIUM_PATH`.

## What changed in 3.17.2

- Crowdmark PDFs now preserve the native page elements and computed styles instead of drawing replacement comment boxes: white rounded cards, shadows, opacity, original font sizes, rich text, separate green/pink point values, question badges, margins and image borders.
- Page images are fetched directly from their existing URLs, including lazy-image source attributes. Export never calls a scrolling API and never moves the original viewport. The progress indicator no longer changes document height, preventing browser scroll anchoring from moving the page.
- Native floating comments that extend beyond a page receive enough white gutter to remain fully visible; their text and positions are not clamped or restyled.
- Single-work PDF and course ZIP behavior, native feedback visibility, the ZIP-only marks checkbox and temporary background tab cleanup remain as in 3.17.1.
- Native DOM rendering uses a locally bundled, MIT-licensed subset of html-to-image 1.11.13; no online library dependency or new extension permission. Upstream font-size rounding is disabled to preserve native typography. License is included under `vendor/`.
- Passed 247 unit and 23 Chromium checks (270 total), including zero scrolling at a nonzero viewport position with lazy images, native-vs-PDF annotation pixel comparison and overflow-card coverage. Both modes of the supplied five-page work were exported and visually compared with the saved site, with the viewport unchanged.

## What changed in 3.17.1

- Replaced the standalone Crowdmark panel with a native download icon next to Print, Shareable link and Show/Hide feedback. One work downloads directly as one multi-page PDF.
- A work PDF uses Crowdmark's current feedback visibility at the instant Download is clicked. There is no extra marks checkbox for individual works and no extension setting overrides the native control.
- Course downloads use a native course-toolbar icon and a small dialog. The marks checkbox appears only in this ZIP dialog; its choice is remembered. The ZIP contains one complete PDF per exported work plus a readable result report.
- Fixed the actual download failure: the supplied network capture shows `X-Frame-Options: DENY` and `frame-ancestors 'none'`. The exporter no longer uses iframes. It reads the open work directly; course collection uses sequential inactive top-level tabs in the existing session, closes them after use, and cleans up on cancellation or closing the originating tab. Session-backed job routing survives service-worker restarts.
- A failed work is skipped and reported; no truncated PDF is presented as complete. Partial course archives are explicitly named and reported.
- Passed 247 unit and 20 Chromium flow checks. Flow tests run the actual broker source with mocked Chrome APIs and real top-level browser tabs; responses retain frame denial. PDF pages are decoded and rendered with Poppler to check marked and unmarked pixels.
- Separately exported both marked and clean five-page PDFs from the newly supplied saved work; checked PDF page count and visual rendering. The native toolbar was visually inspected. No live authenticated user account was accessed.
- See `CROWDMARK_RU.md` for usage.

## What changed in 3.17.0

- Added a Crowdmark download panel on student work, course, current-course list, and archived-course list pages.
- Download one complete image-based work or all available linked works in the selected course as a single ZIP, with a separate folder per work and sequential PNG pages at original scan resolution.
- Teacher marks & comments is remembered. It controls on-page visibility and burns SVG drawings, comment text and question scores into exported PNG pixels when enabled; disabling it exports the original scans without those layers.
- Course export uses sequential authenticated same-origin frames so Ember-rendered content and lazy pages load normally. Progress, cancellation, a repeat-download link, and explicit partial-archive reports are included. Leave the originating tab open.
- Added a bounded image-only background reader for Crowdmark/CDN scans that do not allow canvas access from the page. New host access covers Crowdmark, CloudFront and Amazon S3; the existing SFU network proxy is unchanged.
- Added six automated unit checks and five Chromium flow checks (mocked Chrome APIs/network), including actual PNG pixel comparisons for SVG and comments, whole-course collection, unavailable works, archived courses, persistence and cancellation. All 262 bundled tests pass.
- Separately validated all four supplied saved Crowdmark pages: current and archived course discovery, and seven-page marked/clean PNG exports from the supplied work. This is offline fixture validation, not a live authenticated Crowdmark test. Non-image answer formats are explicitly reported as unsupported rather than silently omitted.
- See `CROWDMARK_RU.md` for installation and usage.

## What changed in 3.16.1

- Added feature-wide regressions, a 117-program public Calendar corpus, eight actual Course Outlines API responses, and Chromium UI tests. Student histories and third-party response scenarios are explicitly synthetic.
- Added `TESTING_RU.md`: a feature-by-feature test matrix, difficult conditions, expected outcomes, source provenance, and manual live checks for signed-in or external integrations.
- Fixed earned credits counting failed/ungraded attempts, GPA repeat selection and unfinished-retake handling, cache clearing academic data, null-score sorting/averaging, explicit parenthetical first-name aliases, unused prerequisite alternatives, and invalid adjacent CourseDiggers metrics.
- Run `npm ci`, `npx playwright install chromium --only-shell`, then `npm run test:all`. JSON and JUnit results are written to `test-results/`. The browser tests use a real Chromium DOM with isolated mocked Chrome APIs; they do not sign into user accounts or claim live third-party availability.

## What changed in 3.16.0

- Added a compact green unit-progress bar above Program Requirements on SFU Calendar program pages: completed / required units, percent, units remaining, and a separate in-progress count.
- Uses the opened calendar's requirements for all programs, including majors, joint majors, minors and honours, rather than a subject whitelist. Where the page publishes the overall degree minimum, that is the target; otherwise it shows the minimum calculated from the program's listed requirements. No blanket 120-unit assumption is applied.
- Stream and credential selectors keep alternative pathways separate and remember the selected pathway for that program. Optional concentrations remain tracked inline without being added to the major's unit total.
- Broad unit requirements include their nested course lists; alternative bundles and repeated/identical courses count once. Additional electives cannot reuse mandatory core credit. Failed, planned, ungraded and current courses do not turn the bar green. Missing saved units and unresolved minimum grades require review.
- Expand Units breakdown and What still needs checking for the calculation and unresolved conditions. Linked requirements, approvals and prose conditions are marked for review; reaching the unit target does not clear graduation requirements.
- Fixed previously saved helper badges being re-read as stream names or Calendar instructions.
- Validated both supplied Calendar examples and representative Business, MBB and Engineering fixtures; parsing smoke checks cover all 117 major/joint-major pages in the bundled Fall 2026 program index. This checks the generic meter's coverage, not full automated graduation clearance for every program.

### Test the extension

Load the unpacked folder in Chrome as before. Development tests only: run `npm ci`, then `npm test`. The development dependency is not needed to use the extension.

## What changed in 3.15.4

- Native expanded Calendar descriptions show a compact Can take / Prerequisites not met / Credit restricted / Needs review marker under the original requirements.
- The marker follows complete prerequisite rules and credit exclusions, updates with saved history, hides with the native description and is removed when the helper is disabled. It never enters its own rule evaluation.

## What changed in 3.15.3

- Expanded native Calendar descriptions highlight course links only, preserving text, navigation and native expand/collapse. Dynamic descriptions and history changes refresh the highlights.
- Credit exclusions recognize “cannot take”, a named target course, and “Students who have taken … first may not then take”.
- Minimum grades remain scoped to their semicolon-delimited alternative; computing experience can be evidenced by saved completed CMPT courses. Without evidence it remains unknown.

## What changed in 3.15.2

- Grades after parenthesized prerequisite groups are applied to that group; a final shared qualifier applies to the preceding requirements. Stronger course-specific minimum grades remain enforced.
- Recommendations at the end of a sentence (is/are recommended) no longer block eligibility.
- Substitutions accept “with a grade of at least” and parenthesized alternative target courses.
- Added regressions for the supplied CMPT 371, 308, 404 and 407 cards, including failing/unknown grades and missing required courses.

## What changed in 3.15.1

- Requirements appear directly as the original sentence, with green/red/amber condition highlights. No expandable rule tree.
- Recommendations are optional, substitutions are alternative pathways, course lists preserve OR, and credit exclusions apply to every pathway.
- Written-out unit counts, subject names and Writing prerequisites are recognized. R markers use tinted backgrounds without a white circle; button dimensions are unchanged.

## What changed in 3.15.0

- Course cards show prerequisite status and expandable saved results instead of the ranking-source subtitle.
- Small ✓ / × / ? markers on existing R buttons preserve their dimensions.
- Official Calendar rules support AND/OR groups, course-specific minimum grades, total/upper/lower-division and subject units, successful attempts and identical courses. Retakes count once for credits; ongoing courses do not count as completed. Unverified conditions remain unknown.

## What changed in 3.14.0

- Course insight cards open as persistent side panels when space permits. A natural left/right outer gutter is used first, preserving the page's width. On wide SFU pages without enough gutter, reserves a separate right column while retaining a readable main area.
- Side panels stay fixed during page scrolling, have their own scrolling and a sticky header/close button, and remain open while clicking or interacting with the page. No backdrop or page-scroll lock is added. Clicking another R updates the same card; newly opened courses start at the top.
- CourSys tables that retain a fixed native width stay inside a horizontal scroll area, keeping every column reachable without extending under the panel.
- Close, Escape, disabling course cards and narrow-screen transitions remove the reserved column and restore the native layout. Narrow or short windows use the existing anchored popup; outside clicks continue to close that popup.
- Verified both supplied Calendar/CourSys captures at wide and narrow sizes: non-overlap with native content, independent scrolling, natural-gutter and reserved-column modes, repeated rendering without cumulative shrinking, resize transitions, close/Escape restoration and existing forecast/history integration.

## Previous changes in 3.13.2

- Made season tiles and Last/Next Offered cards smaller, with tighter spacing, softer borders and a compact status beside the Next Offered label. Removed redundant date-card captions while preserving accessible source/estimate descriptions.
- Replaced the generic yearly message with a season-specific Typical pattern: Each Spring, Spring & Fall each year, Every term, or Spring · every 2 years. Mixed/unclear patterns describe varying seasons or insufficient history. Inactive history is explicitly labeled Past pattern.
- Confirmed/estimated/unknown dates and their calculations remain unchanged. Verified specific pattern labels, compact desktop/mobile cards and forecast/history integration.

## Previous changes in 3.13.1

- Last Offered and Next Offered now have separate, prominent date cards below the seasonal indicators, with larger semester/year text. Next Offered is always visible.
- The earliest actual future CourSys term has a Scheduled badge. When none is recorded, a consistent recent seasonal annual/biennial pattern can supply an explicitly Estimated date. Biennial estimates retain the observed year alignment.
- Estimates require a recurring season supported by at least three offering years. Sparse, irregular or inactive old histories show Not announced instead of inventing a date. Current semesters are never presented as future offerings, and published future sections take priority over estimates.
- Verified confirmed/estimated/unknown states, annual and two-year dates, last-offered isolation, mobile date cards and existing history/campus filtering.

## Previous changes in 3.13.0

- Rebuilt the offering-history overview around three fixed year-free tiles: Spring, Summer, Fall. Bright tiles mark usual teaching seasons; occasional/single observations and older-only or absent records have separate text states. The three tiles also remain present with empty history.
- Last offered shows the latest recorded past/current term below the tiles. Future sections are excluded from past frequencies and the last-offered date, with the nearest known future offering shown separately as Next scheduled.
- Added an observed cadence: yearly, about every two years, irregular timing or limited history. Biennial detection requires at least three distinct offering years and repeated two-year gaps; multiple sections, instructors or semesters in one year cannot create a false cycle. Older inactive patterns are labeled as past patterns.
- Season habits use unique past terms within the last six calendar years; a usual season needs at least two recent observations and either at least half of eligible years or a repeated biennial season pattern. Sparse and stale observations do not receive the usual-season highlight.
- The complete recorded-semester list, instructors, campus filters and known scheduled sections remain available in the expandable history. Removed the old sliding three-semester tiles and default campus-detail panel.
- Verified annual/biennial/irregular patterns, scheduled-only and empty history, Winter alias deduplication, stale data, last-offered dates, campus filtering, the forecast/card integration, desktop/mobile layout and expanded history.

## Previous changes in 3.12.2

- Historical grading now uses shared assessment groups. Assignments, homework, exercises, quizzes, spelling variants such as Assigments/Honmework, and combined assignment/quiz labels share Assignments & quizzes. Numbered tests and midterm variants share Tests & midterms.
- Final Project is classified as Projects; final presentations retain their presentation group. A shared percentage across different groups remains a combined group and is never arbitrarily divided.
- Components are summed inside each original outline before calculating group averages, ranges and frequencies. Each outline contributes once to a group's frequency. Means preserve the original 100% total; zero-weight-only groups are hidden.
- Expand Included labels to inspect original component names; complete source outlines and original weights remain available. Different parallel-section schemes are not collapsed just because their broad group totals match.
- Verified all 23 MATH 308 and 14 complete ECON 331 schemes from the supplied pages. Both summaries now have four groups, with original sample counts and totals preserved.

## Previous changes in 3.12.1

- Added a visible outline-search status with an animated spinner, current search stage, checked-term counter, section counter and progress bar. It appears immediately, remains visible while course history loads, and is replaced by the result. Respects reduced-motion settings.
- Fixed catalogue Notes being mistaken for a published outline. Credit exclusions, generic policies, materials and book lists alone no longer stop historical lookup; substantive course details or grading are required. The same check applies to native CourSys rows arriving during loading.
- Removes stale Notes-only helper output on restored pages and uses a new historical cache version. When complete CourSys history is available, checks the assigned instructor's known semesters first, newest first, before scanning other instructors for grading statistics.
- Reproduced both supplied MATH 152 and MATH 158 Spring 2027 failures against official API data. Confirmed the MATH 152 fallback to Brenda Davison's Spring 2021 outline and historical grading for unassigned MATH 158; verified loader stages, completion/cleanup, current-content priority, mobile layout and reduced motion.

## Previous changes in 3.12.0

- Removed the long evidence/season-weighting note below instructor forecasts. Candidate names and estimated percentages remain.
- On a CourSys section page with no published outline, checks the current official SFU Course Outlines API first, bypassing stale response caches. If still unavailable, searches the course's dated CourSys history (up to 24 recent past terms; eight years of terms when no history is available).
- Shows the latest published outline for the assigned instructor, matching full instructor identities and the same course. Uses the normal CourSys outline table, retains rich course details, materials, books and grading notes, and links the exact source semester and section. A past outline is explicitly attributed and does not replace current instructor, schedule or prerequisites.
- If no matching instructor outline is found, shows historical grading averages, ranges and component frequencies from other published outlines, with all source links and their original weights. Unassigned instructors use the same course-level summary. The note describes the checked history rather than claiming an instructor has never taught the course.
- Averages include only numeric schemes totaling 100% (within rounding tolerance). Missing components count as zero; identical same-teacher, same-term parallel-section schemes count once. Mixed components keep their original labels; ranges, per-item weights, bonuses and incomplete schemes remain linked as sources but do not enter averages.
- Existing native outlines take priority. If CourSys finishes loading current content during historical loading or display, all historical rows and attribution are removed. Disabling the helper also removes these additions. Remote rich text is rebuilt with safe formatting; scripts and active markup are discarded.
- Verified the supplied Spring 2027 CMPT 354 page against Martin Ester's official Spring 2026 outline (40% assignments, 20% midterm, 40% final), the supplied completed 2026 page, source attribution, grading statistics, current-outline races, cache bypass, instructor/term/course matching, and desktop/mobile rendering. Subject layout, inline professor forecasts and existing core checks remain passing.

Official API: https://www.sfu.ca/outlines/help/api.html

## Previous changes in 3.11.2

- Removed Subject shortcut and star title attributes that triggered CourSys hover tooltips. Descriptions and pin/unpin actions remain available to screen readers.
- Shortcuts appear in one horizontal row directly below Subject, outside document flow so lower form fields do not move. Additional pins scroll horizontally on narrow screens.
- Typed search opens below the shortcuts without covering them. Pin persistence and native filtering remain unchanged.

## Previous changes in 3.11.1

- Subject shortcuts stay visible directly below the input, including all pinned subjects and up to three personalized defaults. Choosing or clearing a search never hides the shortcuts.
- The separate dropdown opens only while typing and shows matching subjects. Pinning a search result immediately adds it below the input without changing the current filter.
- Reduced star size in both shortcuts and search results. Pins remain persistent; shortcuts support keyboard selection and unpinning.

## Previous changes in 3.11.0

- Opening the CourSys Subject search shows up to three shortcuts based on unique completed courses per subject. Completed transfers count; failed, planned, in-progress and ungraded courses do not. Retakes count once. No subject filter is changed merely by opening the menu.
- Pin or unpin any searched subject with its star. Pinned subjects appear first and fill the default shortcut slots before automatic recommendations. If more than three subjects are explicitly pinned, all pins remain available in the menu.
- Subjects show their completed-course count. Search still finds other subjects; All subjects and keyboard navigation remain available. Pinning does not select a subject or submit the filter.
- Pins persist across reloads and sync through extension storage, are included in Settings export/import, survive cache clearing, and are removed by an explicit preferences reset.
- Verified ranking, retakes, failed/IP/planned exclusions, pin/unpin, persistence, native filter changes, keyboard selection, settings export and cache clearing on the supplied CourSys page. Existing professor and course-export checks pass.

## Previous changes in 3.10.0

- Fixed the WQB transfer-credit data flow. Official per-attempt designations in Academic Requirements take priority over the nominal SFU course's public catalogue/API flags. This prevents a missing transfer B-Hum credit from consuming a flexible Hum/Soc course and incorrectly leaving B-Soc at 4/6.
- Expanded goSFU report rows automatically sync WQB metadata and official allocations. This sync preserves planner grades and semester placement; a partially collapsed report does not erase previously captured details. Existing imported snapshots also contribute actual attempts directly to WQB calculations.
- Fixed course-history imports skipping WQB-only changes when grade, units and status had not changed. A page without a WQB column no longer overwrites saved designations with an empty list.
- Added small native-page progress badges for concentrations, streams, options, tracks and specializations. CS concentrations enforce four courses including two at level 400; MBB and Economics subject/level quotas, Business choice groups, and other stated group rules are evaluated separately.
- Course reuse within a pathway is prevented for additional elective groups. In-progress courses do not complete a pathway; unresolved approval, extra electives, labs, residency or other conditions remain marked for review. A pathway badge describes its course requirements, not an awarded concentration or the whole degree.
- Reviewed all 570 linked Calendar program pages and bundled 238 named pathway definitions on 102 pages. Where requirements live on another linked program page, its bundled course progress is available; a different calendar period is marked for review rather than silently treated as current.
- Verification includes the exact supplied transfer-credit discrepancy, metadata-only import updates, repeated sync, six CS concentrations, nine Business concentrations, MBB streams, Economics concentrations and catalogue coverage.

After updating, open goSFU Academic Requirements and expand WQB/Breadth to sync your official transfer designations, then reload the Calendar page. Alternatively import the saved report HTML through Settings → Import courses.

## Previous changes in 3.9.0

- WQB progress now appears inline in the original SFU program page table: other/lower W, upper W in the major, Q, B-Hum, B-Soc, B-Sci, and additional breadth. Hover a small status badge to see the actual courses and units used. No extra dashboard is added.
- Bundled official Fall 2026 metadata for all 2,971 undergraduate courses across 86 subject directories, including 521 WQB-designated courses. Each course retains its designation, units, source URL and calendar period. Program pages show compact designation labels alongside their courses.
- Fetches the official Course Outlines API `info.designation` for the semester and section actually taken, falling back to that semester's calendar course page. Caches facts and avoids re-fetching imported Academic Requirements designations. Multiple sections with different designations require the recorded section.
- WQB credit requires C- or better, uses actual attempts and counts retakes once. An equivalent does not inherit another course's WQB designations. Upper W must be in the major and taken at SFU; W transfer credit requires an approved designation. Two-course/unit minima, joint-program and second-degree rules are applied.
- Allocates each course to at most one breadth category, including additional breadth; W and Q may overlap with breadth. Matching official report allocations take priority. In-progress courses never become completed merely because APR reports a requirement as satisfied.
- Historical designations that cannot be verified are marked for review. Unknown major-subject cases remain provisional unless a matching official report supplies the allocation.
- Course exports now include WQB facts per attempt, their sources, cached historical metadata, policy notes and coverage gaps; importing restores this information.

Official sources: https://www.sfu.ca/outlines/help/api.html and https://www.sfu.ca/students/calendar/2026/fall/fees-and-regulations/enrolment/WQB.html

## Previous changes in 3.8.3

- Completed calendar equivalents now count toward the course, its choice group, and its section without requiring an imported Academic Requirements report. These substitutions have yellow badges and highlights, including approved substitutions; directly completed courses stay green.
- Equivalent badges use compact text such as `Completed · equiv. CMPT 130`. Evidence, grade and term remain in the tooltip. All inline status badges use smaller type.
- Reciprocal calendar credit relationships provide the fallback estimate; the tooltip distinguishes this from report-approved substitutions. Failed and in-progress equivalents do not count as completed, minimum grades still apply, and an approved combination still requires all parts.
- A passed source cannot count twice within one requirement. A directly completed alternative takes priority over unused conditional alternatives.

## Previous changes in 3.8.2

- Added inline completion badges to the existing introductory text above each course group (for example, “and one of”).
- Concrete section headings such as Lower Division Requirements also show completion when all their course groups are closed. Approved substitutions count; planned or in-progress courses do not turn a section green. Additional non-course rules remain separate.
- Section status updates when saved course data changes, with no duplicate badges and no added dashboard.
- Verified completed choices, a partially finished section, completion after final grades including approved replacements, and repeated refreshes.

## Previous changes in 3.8.1

- Removed the entire added Program Progress interface from calendar pages: no banner, dashboard, counters, filters, path selectors or added program directory. The original SFU page stays in place with inline course highlights and status badges only.
- Confirmed substitutions now show the actual course used, for example `Completed · via CMPT 130`, instead of leaving CMPT 120 as Remaining. Approval is scoped to the program named in the saved Academic Requirements report.
- Added credit-overlap relationships extracted from official Fall 2026 course descriptions. Overlap alone is not treated as approval to replace a degree requirement; an unconfirmed case is amber and marked for review. Unique substitutions in an accepted APR course group can be matched using these relationships.
- One required course replaced by a combination of courses requires the complete accepted combination; taking only one part cannot turn the requirement green. In-progress and planned substitutes retain their actual status.
- If a choice requirement is already satisfied, untaken alternatives are marked `Choice already satisfied`, rather than falsely marked as courses completed.
- Import a saved goSFU Academic Requirements HTML file through Settings → Import courses, or use the save/import button on the expanded goSFU report. Existing imports and rich course exports remain supported.
- The ordinary grey professor prediction text remains unchanged.

## Use

Update the extension and reload the calendar program page. Existing recorded courses are highlighted automatically. For program-approved substitutions, import your saved Academic Requirements report through Settings → Import courses, then reload the program page. Tooltips explain the substitution evidence. Yellow indicates a substitution. Calendar-based substitutions are counted as estimates; tooltips identify the evidence and whether program approval was verified.

## Validation

Forecast, program-rule, substitution and WQB tests are under `tests/`. WQB integration was checked against the saved native calendar table and an expanded report, with separate API-shape, historical-cache, transfer, breadth-allocation and export round-trip checks. Native-page integration verified removal of the added panel, CMPT 130/135 substitution highlights from the supplied report, satisfied alternative choices, and yellow calendar-based completion without a matching report, including section status. Export/import round trips preserve the existing records and metadata. No personal report or transcript is bundled in this extension.

## Main features

### Course Planner
- Organize courses by semester.
- Track Taken, Planned, Transfer, and In Progress courses.
- Import My Course History from goSFU.
- Store grades and course credits.
- Calculate cumulative GPA with retake handling.
- Calculate year standing automatically from completed Taken + Transfer credits.
- Export/import Course Planner data from Settings.

### SFU page enhancements
- RateMyProfessors rating badges and compact professor controls.
- Overall or course-specific rating scope.
- CourSys professor-score sorting with cached/batched lookups.
- Course R insights with teaching history and CourseDiggers statistics.
- Searchable CourSys subject selection.
- Hide courses already saved in Course Planner.
- Support for CourSys, SFU Calendar, Course Outlines, goSFU Course Cart, and mySchedule.

### Settings
- Per-site enable/disable controls.
- Rating display/source controls.
- Course insight and warning controls.
- Light/dark/automatic extension theme and SFU dark mode.
- Cache and diagnostic tools.
- Export/import and reset tools.

## Install locally

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Choose **Load unpacked**.
4. Select this folder.

## Architecture

- `background.js` — cross-origin requests, short-lived request cache, navigation, diagnostics, migration cleanup.
- `content.js` — SFU page integration, ratings, course insights, CourSys sorting, course-history import.
- `popup.html/js/css` — quick controls and navigation.
- `taken-courses.html/js/css` — Course Planner and GPA.
- `settings.html/js/css` — preferences, export/import, diagnostics.
- `modules/course-insights.js` — shared course-insight helpers.
- `modules/course-manager-ui.js` — Course Planner UI helpers.

The extension does not submit SFU enrolment actions automatically.
