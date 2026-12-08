"use strict";

globalThis.SFURatings = (() => {
  /** @param {unknown} value */
  function number(value, min = -Infinity, max = Infinity) {
    if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= min && parsed <= max ? parsed : null;
  }

  /** @param {unknown} value */
  const stars = value => number(value, 1, 5);

  /** @param {unknown[]} values */
  function average(values) {
    const valid = values.map(stars).filter(value => value !== null);
    return valid.length ? valid.reduce((sum, value) => sum + value, 0) / valid.length : null;
  }

  return { number, stars, average };
})();
