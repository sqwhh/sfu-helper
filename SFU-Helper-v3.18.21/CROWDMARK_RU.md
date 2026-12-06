# Crowdmark — SFU Helper 3.17.6

## Install the update

Extract the ZIP, replace the files in the connected extension folder, click Reload at `chrome://extensions`, and reload Crowdmark. Alternatively, use Load unpacked for the new folder and disable the old copy.

## Download a course in the current tab

1. Open a course or the current/archived course list.
2. Click the folder/download icon, choose a course and whether to include teacher marks, then click Download ZIP.
3. Leave the tab untouched. The extension first loads a fresh course page, visits each work in this same tab, and returns to the selected course to download the ZIP.
4. The overlay shows Completed, Remaining, unavailable works, the current work/page and rendering step. Clicking, typing, touching, scrolling or leaving the tab stops the export. Moving the mouse alone does not stop it.
5. Stop also cancels the export. Download completed works saves a partial ZIP containing only fully collected works. Close dismisses the overlay and removes temporary pages. Download again saves the ready ZIP again.

No extra windows or tabs are created. Planned navigation retains the collected pages; a manual page reload stops the export. Closing the tab also removes cached pages.

## Download one work

The PDF icon appears beside Print and Show/Hide feedback for graded work, or in the header of a submitted assignment awaiting grading. There is no need to enter Edit and resubmit.

Supported pages are saved in their original order: ordinary scans, multiple-choice sheets, uploaded image pages and unanswered-question blocks. An unanswered question is included with its label, prompt and “This question wasn't answered” notice, even if no image was submitted. A work containing only such questions can also be saved.

The current native feedback visibility controls marks for a single PDF. Course ZIPs use the marks checkbox in the launch dialog. Separate grading layers are removed in clean mode; ink already inside the original scan cannot be removed separately.

## Rendering and errors

Progress reports whether a page is being downloaded, decoded, copied, rendered or encoded. Rendering does not wait for browser animation frames. Slow or failed operations have finite timeouts and can be cancelled; they do not wait indefinitely.

Unavailable or unsupported works are reported in README.txt and export-report.json inside the ZIP. An unanswered question is not treated as an unavailable work. A genuine rendering/download failure is reported instead of presenting a truncated work as complete.

A signed-in Crowdmark session is required. Temporary JPEG pages are limited to 700 MB per course, with a ZIP limit of about 800 MB. See TEST_RESULTS_RU.md and test-results/ for validation and its limits. These documentation filenames are retained for compatibility; the current instructions and export interface are English.
