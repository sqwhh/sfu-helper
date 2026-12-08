"use strict";

globalThis.SFUAcademicStore = (() => {
  let opening;
  function open() {
    opening ||= new Promise((resolve, reject) => {
      const request = indexedDB.open("sfu-helper-academic-v1", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("private");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }).catch(error => {
      opening = undefined;
      throw error;
    });
    return opening;
  }

  async function transaction(mode, change) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("private", mode);
      const store = tx.objectStore("private");
      const request = change(store);
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
      tx.onerror = () => reject(tx.error);
    });
  }

  const read = async () => await transaction("readonly", store => store.get("academic")) || {};
  const write = data => transaction("readwrite", store => store.put(data, "academic"));
  return { read, write };
})();
