"use strict";

// Future-ready SFU course credit catalog.
// Course History import fills chrome.storage.local.settings.takenCourseCreditCatalog
// with official CRSE_UNITS values for the student's own courses. This object is
// intentionally separate so a full prebuilt SFU credit database can be bundled later
// without changing the Taken Courses data model.
window.SFU_COURSE_CREDIT_CATALOG = Object.freeze({});
window.SFU_COURSE_CREDITS = window.SFU_COURSE_CREDIT_CATALOG;
