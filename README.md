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
