"use strict";

globalThis.SFUPublicCache = (() => {
  const limit = 128;
  const maxEntryChars = 128 * 1024;
  let opening;
  let writes = Promise.resolve();

  function open() {
    if (opening) return opening;
    opening = new Promise((resolve, reject) => {
      const request = indexedDB.open("sfu-helper-public-http-v1", 2);
      request.onupgradeneeded = event => {
        if (event.oldVersion < 1) request.result.createObjectStore("responses").createIndex("expiry", "expiresAt");
        if (event.oldVersion < 2) {
          const derived = request.result.createObjectStore("derived");
          derived.createIndex("expiry", "expiresAt");
          derived.put(0, "!generation");
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error("Public cache is busy"));
    }).catch(error => {
      opening = undefined;
      throw error;
    });
    return opening;
  }

  async function transaction(mode, run, storeName = "responses") {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const result = run(tx.objectStore(storeName));
      tx.oncomplete = () => resolve(result?.result);
      tx.onabort = () => reject(tx.error);
      tx.onerror = () => reject(tx.error);
    });
  }

  function enqueue(run) {
    writes = writes.then(run).catch(() => {});
    return writes;
  }

  async function get(key) {
    const entry = await transaction("readonly", store => store.get(key)).catch(() => null);
    const response = entry?.response;
    if (!(entry?.expiresAt > Date.now()) || response?.ok !== true || response.status !== 200
        || typeof response.responseText !== "string" || response.responseText.length > maxEntryChars) return null;
    return entry;
  }

  function put(key, entry) {
    if (entry.response.responseText.length > maxEntryChars) return Promise.resolve();
    return enqueue(() => transaction("readwrite", store => {
      store.put(entry, key);
      evict(store, limit);
    }));
  }

  function evict(store, maximum) {
    const count = store.count();
    count.onsuccess = () => {
      let excess = count.result - maximum;
      const eviction = store.index("expiry").openCursor();
      eviction.onsuccess = () => {
        const cursor = eviction.result;
        if (!cursor || (excess <= 0 && cursor.key > Date.now())) return;
        cursor.delete();
        excess--;
        cursor.continue();
      };
    };
  }

  const clear = () => enqueue(() => transaction("readwrite", store => store.clear()));
  return { get, put, clear, transaction, evict };
})();
