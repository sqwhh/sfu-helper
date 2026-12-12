"use strict";

const SFUReviewStore = (() => {
  const cache = new Map();
  const enabled = typeof SFU_PACKAGED_REVIEWS === "undefined" || SFU_PACKAGED_REVIEWS;

  async function readBucket(key) {
    const response = await fetch(chrome.runtime.getURL("data/rmp/" + key + ".bin"));
    if (!response.ok) throw new Error("Missing review data");
    const stream = response.body.pipeThrough(new DecompressionStream("gzip"));
    return new Response(stream).json();
  }

  return async ({ professorId }) => {
    if (!enabled || typeof professorId !== "string" || !/^[1-9]\d*$/.test(professorId)) return null;
    const key = Number(professorId) % 64;
    let request = cache.get(key);
    if (request) {
      cache.delete(key);
    } else {
      if (cache.size >= 8) cache.delete(cache.keys().next().value);
      request = readBucket(key).catch(() => {
        if (cache.get(key) === request) cache.delete(key);
        return null;
      });
    }
    cache.set(key, request);
    const bucket = await request;
    const profile = bucket?.[professorId];
    return profile?.professorId === professorId ? profile : null;
  };
})();
