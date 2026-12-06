"use strict";

(() => {
  if (window.__sfuHelperCourseHistoryBridgeInstalled) return;
  window.__sfuHelperCourseHistoryBridgeInstalled = true;

  document.addEventListener("sfu-helper-open-course-history", () => {
    if (document.documentElement.dataset.sfuHelperCourseHistorySubmitted === "true") return;
    const action = String(
      document.documentElement.dataset.sfuHelperCourseHistoryAction
      || "DERIVED_SSSACA2_SSS_ACAD_HISTORY"
    );
    const form = document.forms?.win0 || document.querySelector("form[name='win0']");
    if (typeof window.submitAction_win0 !== "function" || !form) {
      document.dispatchEvent(new Event("sfu-helper-course-history-bridge-not-ready"));
      return;
    }

    document.documentElement.dataset.sfuHelperCourseHistorySubmitted = "true";
    try {
      // Call the existing PeopleSoft function directly. Do not click or navigate to
      // its javascript: URL because the SFU Content Security Policy blocks it.
      window.submitAction_win0(form, action);
      document.dispatchEvent(new Event("sfu-helper-course-history-opened"));
    } catch {
      delete document.documentElement.dataset.sfuHelperCourseHistorySubmitted;
      document.dispatchEvent(new Event("sfu-helper-course-history-bridge-failed"));
    }
  });
})();
