"use strict";

globalThis.SFUDiagnostics = (() => {
  const actions = new Set([
      "cache.clear",
      "cache.clearContent",
      "content.loaded",
      "courseManager.export",
      "courseRanking.close",
      "courseRanking.historicalInstructors",
      "courseRanking.historySort",
      "courseRanking.historyToggle",
      "courseRanking.loaded",
      "courseRanking.open",
      "courseRanking.rankScopeChanged",
      "courseRanking.refreshOpenCard",
      "courseRanking.renderMenu",
      "coursys.backgroundScan",
      "coursys.bridgeCourseData",
      "coursys.fallbackVisibleData",
      "coursys.fullCourseData",
      "coursys.rowInstructors",
      "coursys.scoreSort.courseScore",
      "coursys.scoreSort.fastPipeline",
      "coursys.scoreSort.sorted",
      "coursys.scoreSort.strategy",
      "coursys.subjectSearch.select",
      "debugReport.downloaded",
      "debugReport.requested",
      "extension.backgroundStarted",
      "extensionPage.open",
      "extensionPage.openFailed",
      "log.reset",
      "network.fetch",
      "popup.initFailed",
      "popup.opened",
      "rmp.graphql.cacheHit",
      "rmp.graphql.cooldown",
      "rmp.graphql.error",
      "rmp.graphql.response",
      "rmp.graphql.skipped",
      "rmp.graphql.timeout",
      "rmp.match",
      "rmp.matchMissing",
      "rmp.professor.autocompleteComplete",
      "rmp.professor.autocompleteException",
      "rmp.professor.cacheHit",
      "rmp.professor.graphqlComplete",
      "rmp.professor.graphqlException",
      "rmp.professor.graphqlStepException",
      "rmp.professor.htmlComplete",
      "rmp.professor.htmlException",
      "rmp.professor.promiseHit",
      "rmp.professor.searchStart",
      "rmp.professor.sharedCacheHit",
      "rmp.ratings.graphqlBatch",
      "rmp.ratings.graphqlBatchException",
      "rmp.resolveInstructorAlias",
      "rmp.scorePill.error",
      "rmp.search.autocomplete",
      "rmp.search.graphqlBatch",
      "rmp.search.graphqlBatchException",
      "rmp.search.html",
      "runtime.error",
      "runtime.unhandledRejection",
      "settings.bulkUpdate",
      "settings.export",
      "settings.initFailed",
      "settings.opened",
      "settings.takenCoursesUpdate",
      "settings.update",
      "settings.updated",
      "storage.localQuotaCacheClear",
      "takenCourses.filtered",
      "takenCourses.hiddenFallback",
      "takenCourses.importCourseHistory.empty",
      "takenCourses.importCourseHistory.error",
      "takenCourses.importCourseHistory.openPlanner",
      "takenCourses.importCourseHistory.openPlannerFailed",
      "takenCourses.importCourseHistory.success",
      "takenCourses.importCourseHistory.widgetDismissed",
      "takenCourses.importCourseHistory.widgetShown",
      "takenCourses.openCourseHistory.bridgeRequest",
      "takenCourses.openCourseHistory.controlClick",
      "takenCourses.openCourseHistory.submitAction"
  ]);
  const levels = new Set(["debug", "info", "warn", "error"]);
  const counters = {
    status: [0, 599], durationMs: [0, 86400000], responseBytes: [0, 32000000],
    cooldownMs: [0, 86400000], removed: [0, 100000], entries: [0, 100000]
  };

  function event(entry) {
    const action = actions.has(entry?.action) ? entry.action : "event";
    const details = {};
    if (/^(network|cache|rmp)\./.test(action)) {
      for (const [key, [min, max]] of Object.entries(counters)) {
        const value = entry.details?.[key];
        if (typeof value === "number" && Number.isFinite(value) && value >= min && value <= max) {
          details[key] = Math.round(value);
        }
      }
      for (const key of ["ok", "timedOut", "cacheHit", "graphqlError"]) {
        if (typeof entry.details?.[key] === "boolean") details[key] = entry.details[key];
      }
      if (["rmp", "coursys", "calendar", "coursediggers"].includes(entry.details?.provider)) {
        details.provider = entry.details.provider;
      }
    }
    return { action, level: levels.has(entry?.level) ? entry.level : "info", details };
  }

  return { event };
})();
