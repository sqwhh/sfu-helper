"use strict";

(() => {
  const YEAR_LEVELS = Object.freeze([1, 2, 3, 4]);
  const CREDITS_PER_YEAR = 30;
  const FINAL_YEAR_THRESHOLD = 90;
  const TERM_ORDER = Object.freeze({ spring: 0, summer: 1, fall: 2 });
  const TERM_LABELS = Object.freeze({ spring: "Spring", summer: "Summer", fall: "Fall" });

  function normalizeYearLevel(value) {
    const numeric = Number.parseInt(value, 10);
    return YEAR_LEVELS.includes(numeric) ? numeric : 1;
  }

  function yearLevelLabel(value) {
    const level = normalizeYearLevel(value);
    return level >= 4 ? "Year 4+" : `Year ${level}`;
  }

  function normalizeCredits(value) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric) || numeric < 0) return 0;
    return Math.round(numeric * 100) / 100;
  }

  /**
   * Derive academic standing from completed credits.
   * 0–29.99 = Year 1, 30–59.99 = Year 2, 60–89.99 = Year 3,
   * and 90+ = Year 4+. Planned and in-progress credits should not be passed in.
   */
  function deriveCreditProgress(earnedCredits = 0) {
    const credits = normalizeCredits(earnedCredits);
    const yearLevel = credits >= FINAL_YEAR_THRESHOLD
      ? 4
      : Math.max(1, Math.floor(credits / CREDITS_PER_YEAR) + 1);
    const nextThreshold = yearLevel < 4 ? yearLevel * CREDITS_PER_YEAR : null;
    const creditsToNextYear = nextThreshold === null ? 0 : Math.max(0, Math.round((nextThreshold - credits) * 100) / 100);
    const bandStart = (yearLevel - 1) * CREDITS_PER_YEAR;
    const bandEnd = nextThreshold;
    const bandProgress = bandEnd === null
      ? 1
      : Math.max(0, Math.min(1, (credits - bandStart) / Math.max(1, bandEnd - bandStart)));

    return {
      yearLevel,
      yearLabel: yearLevelLabel(yearLevel),
      earnedCredits: credits,
      nextThreshold,
      creditsToNextYear,
      nextYearLabel: nextThreshold === null ? "Final-year standing" : yearLevelLabel(yearLevel + 1),
      bandStart,
      bandEnd,
      bandProgress,
      isFinalYear: yearLevel >= 4,
      source: "completed Taken and Transfer credits"
    };
  }

  function parseTermId(value) {
    const match = String(value || "").trim().toLowerCase().match(/^(20\d{2})-(spring|summer|fall)$/);
    if (!match) return null;
    const year = Number(match[1]);
    const term = match[2];
    return {
      id: `${year}-${term}`,
      year,
      term,
      label: `${TERM_LABELS[term]} ${year}`,
      sortValue: year * 3 + TERM_ORDER[term]
    };
  }

  function currentTerm(date = new Date()) {
    const month = date.getMonth();
    const term = month < 4 ? "spring" : month < 8 ? "summer" : "fall";
    return parseTermId(`${date.getFullYear()}-${term}`);
  }

  function academicYearStart(termId) {
    const parsed = typeof termId === "object" && termId?.year ? termId : parseTermId(termId);
    if (!parsed) return null;
    return parsed.term === "fall" ? parsed.year : parsed.year - 1;
  }

  function academicYearLabel(termId) {
    const start = academicYearStart(termId);
    if (!Number.isFinite(start)) return "Academic year unavailable";
    return `${start}\u2013${String(start + 1).slice(-2)}`;
  }

  // Retained for older surfaces that still need calendar-time progress.
  function deriveAcademicProgress(startTermId, referenceTermId = currentTerm()?.id) {
    const start = parseTermId(startTermId);
    const reference = parseTermId(referenceTermId) || currentTerm();
    if (!start || !reference) {
      return {
        yearLevel: 1,
        yearLabel: "Year 1",
        academicYear: reference ? academicYearLabel(reference) : "Academic year unavailable",
        startLabel: start?.label || "Starting semester not set",
        referenceLabel: reference?.label || "Current term unavailable"
      };
    }

    const startAcademicYear = academicYearStart(start);
    const referenceAcademicYear = academicYearStart(reference);
    const elapsedAcademicYears = Math.max(0, referenceAcademicYear - startAcademicYear);
    const rawLevel = elapsedAcademicYears + 1;
    const yearLevel = Math.max(1, Math.min(4, rawLevel));

    return {
      yearLevel,
      rawLevel,
      yearLabel: yearLevelLabel(yearLevel),
      academicYear: academicYearLabel(reference),
      startAcademicYear: academicYearLabel(start),
      startLabel: start.label,
      referenceLabel: reference.label,
      isFutureStart: start.sortValue > reference.sortValue,
      isExtended: rawLevel > 4
    };
  }

  function canDeleteAddedSemester(termId, lastTermId, currentTermId, compareTermIds) {
    if (!termId || termId !== lastTermId || typeof compareTermIds !== "function") return false;
    return compareTermIds(termId, currentTermId) > 0;
  }

  window.SFUCourseManagerUI = Object.freeze({
    YEAR_LEVELS,
    CREDITS_PER_YEAR,
    FINAL_YEAR_THRESHOLD,
    normalizeYearLevel,
    yearLevelLabel,
    normalizeCredits,
    deriveCreditProgress,
    parseTermId,
    currentTerm,
    academicYearStart,
    academicYearLabel,
    deriveAcademicProgress,
    canDeleteAddedSemester
  });
})();
