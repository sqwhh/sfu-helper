"use strict";

globalThis.SFUDerivedCache = (() => {
  const hour = 3_600_000;
  const limit = 128;
  const maximumChars = 128 * 1024;
  const generationKey = "!generation";
  const storagePrefix = "course-rmp-helper-v2:";

  const policies = [
    [/^professor-v9:/, data => data.confirmedMissing === true ? 6 * hour : data.id || data.legacyId ? 48 * hour : 0],
    [/^course-ratings-v3:/, data => data.source === "graphql-batch" && Array.isArray(data.ratings)
      ? data.complete ? 168 * hour : hour / 3 : 0],
    [/^course-stats-v5:/, data => /^(course-ratings-(course|warning)|no-course-reviews)$/.test(data.source)
      ? data.complete ? 168 * hour : hour / 3 : 0],
    [/^coursediggers-stats-v2:/, data => data.stats && typeof data.stats === "object" ? 24 * hour : 0],
    [/^coursys-course-instructors-v21-unassigned-history:/, data =>
      data.source === "coursys-background-full" && data.full && Array.isArray(data.instructors) ? 168 * hour : 0],
    [/^course-professor-rankings-v19-instructor-forecast:/, data =>
      data.source === "coursys-background-full" && data.fullData && Array.isArray(data.professors) ? 168 * hour : 0]
  ];

  function policy(key) {
    if (typeof key !== "string" || key.length > 240 || /[\x00-\x1f\x7f]/.test(key)) return null;
    return policies.find(([prefix]) => prefix.test(key))?.[1] || null;
  }

  function lifetime(key, data) {
    if (!data || typeof data !== "object" || Array.isArray(data)) return 0;
    return policy(key)?.(data) || 0;
  }

  function entry(key, data, savedAt) {
    const ttl = lifetime(key, data);
    const now = Date.now();
    if (!ttl || !Number.isSafeInteger(savedAt) || savedAt <= 0 || savedAt > now || now - savedAt >= ttl) return null;
    if (JSON.stringify(data).length > maximumChars) return null;
    return { data, savedAt, expiresAt: savedAt + ttl };
  }

  async function put(key, data, savedAt, startedAt) {
    const candidate = entry(key, data, savedAt);
    if (!candidate || !Number.isSafeInteger(startedAt) || startedAt <= 0 || startedAt > savedAt) return false;
    const result = await SFUPublicCache.transaction("readwrite", store => {
      const cleared = store.get(generationKey);
      const existing = store.get(key);
      const outcome = { saved: false };
      existing.onsuccess = () => {
        if (startedAt <= (cleared.result || 0) || startedAt <= (existing.result?.startedAt || 0)) return;
        store.put({ ...candidate, startedAt }, key);
        outcome.saved = true;
        SFUPublicCache.evict(store, limit + 1);
      };
      return { result: outcome };
    }, "derived");
    return result.saved;
  }

  async function get(key) {
    if (!policy(key)) return null;
    const stored = await SFUPublicCache.transaction("readonly", store => store.get(key), "derived");
    if (stored && stored.expiresAt > Date.now() && lifetime(key, stored.data)) return stored;

    const oldKey = storagePrefix + key;
    const legacy = (await chrome.storage.local.get(oldKey))[oldKey];
    if (legacy) {
      const migrated = entry(key, legacy.data, legacy.savedAt);
      // Old history records predate the separation of authenticated and public
      // network requests. Refresh those from the credential-free worker instead.
      const isHistory = /^coursys-course-instructors-|^course-professor-rankings-/.test(key);
      const saved = migrated && !isHistory && await put(key, migrated.data, migrated.savedAt, migrated.savedAt);
      await chrome.storage.local.remove(oldKey);
      if (saved) return migrated;
    }
    return null;
  }

  async function clear() {
    // This record has no expiry index entry, so eviction cannot discard it.
    await SFUPublicCache.transaction("readwrite", store => {
      store.clear();
      return store.put(Date.now(), generationKey);
    }, "derived");
  }

  return { get, put, clear, lifetime };
})();
