"use strict";

globalThis.SFURequests = (() => {
  const maximumBytes = 6 * 1024 * 1024;
  const maximumMemoryChars = 256 * 1024;
  const running = new Map();
  const memory = new Map();
  const waiting = [];
  const cooldowns = new Map();
  let active = 0;
  let generation = 0;
  let clearing = Promise.resolve();

  const failure = (error, status = 0) => ({ ok: false, error, status, responseText: "" });

  function schedule(run, priority) {
    if (waiting.length >= 160) return Promise.resolve(failure("Request queue is busy"));
    return new Promise(resolve => {
      waiting.push({ run, priority, resolve });
      waiting.sort((a, b) => b.priority - a.priority);
      drain();
    });
  }

  function drain() {
    while (active < 6 && waiting.length) {
      const { run, resolve } = waiting.shift();
      active++;
      run().then(resolve, () => resolve(failure("Network request failed"))).finally(() => {
        active--;
        drain();
      });
    }
  }

  async function boundedText(response) {
    if (Number(response.headers.get("content-length")) > maximumBytes) {
      await response.body?.cancel();
      throw new Error("Response exceeds size limit");
    }
    if (!response.body) return "";
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const pieces = [];
    let bytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > maximumBytes) {
          await reader.cancel();
          throw new Error("Response exceeds size limit");
        }
        pieces.push(decoder.decode(value, { stream: true }));
      }
      pieces.push(decoder.decode());
      return pieces.join("");
    } finally {
      reader.releaseLock();
    }
  }

  function retryAfter(response) {
    const header = response.headers.get("retry-after");
    if (header && /^\d+$/.test(header)) return Number(header) * 1000;
    const date = Date.parse(header);
    return Number.isFinite(date) ? date - Date.now() : 30_000;
  }

  async function fetchOperation(operation, deadline) {
    const { url, body, method, kind } = operation;
    const host = new URL(url).hostname;
    if ((cooldowns.get(host) || 0) > Date.now()) return failure("Provider is rate limited", 429);
    const headers = method === "POST"
      ? { "Content-Type": "application/json", Accept: "application/json", Authorization: "Basic dGVzdDp0ZXN0" }
      : kind.endsWith("Html") ? { Accept: "text/html,application/xhtml+xml" }
        : { Accept: "application/json,text/plain,*/*", "X-Requested-With": "XMLHttpRequest" };
    for (let attempt = 0; attempt < 2; attempt++) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) return { ...failure("Request timed out"), timedOut: true };
      try {
        const response = await fetch(url, {
          method, headers, body, credentials: "omit", redirect: "error",
          cache: "no-store", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(remaining)
        });
        if (response.status === 429) {
          const cooldown = Math.min(15 * 60_000, Math.max(1000, retryAfter(response)));
          cooldowns.set(host, Date.now() + cooldown);
          await response.body?.cancel();
          return failure("Provider is rate limited", 429);
        }
        if (response.status < 500 || attempt > 0 || remaining < 500) {
          const responseText = await boundedText(response);
          if (method === "POST" && response.ok && !SFUApiOperations.validResponse(operation, responseText)) {
            if (/rate\s*limit/i.test(responseText)) cooldowns.set(host, Date.now() + 30_000);
            return { ...failure("Incomplete GraphQL response", 200), graphqlError: true };
          }
          return { ok: response.ok, status: response.status, responseText };
        }
        await response.body?.cancel();
      } catch (error) {
        if (error?.name === "TimeoutError" || error?.name === "AbortError") {
          return { ...failure("Request timed out"), timedOut: true };
        }
        if (attempt > 0 || remaining < 500) return failure("Network request failed");
      }
      await new Promise(resolve => setTimeout(resolve, 150 + Math.random() * 150));
    }
    return failure("Network request failed");
  }

  function remember(key, entry) {
    if (entry.response.responseText.length > maximumMemoryChars) return;
    memory.delete(key);
    memory.set(key, entry);
    if (memory.size > 64) memory.delete(memory.keys().next().value);
  }

  /** @param {{method: string, url: string, body?: string, ttl: number, kind: string}} operation */
  function request(operation, { bypassCache = false, timeout = 10_000, priority = 0 } = {}) {
    const key = `${operation.method}:${operation.url}:${operation.body || ""}`;
    const current = running.get(key);
    if (current && (!bypassCache || current.bypassCache)) return current.promise;
    if (!bypassCache && operation.ttl) {
      const cached = memory.get(key);
      if (cached?.expiresAt > Date.now()) {
        remember(key, cached);
        return Promise.resolve({ ...cached.response, cacheHit: true });
      }
      memory.delete(key);
    }
    const startedGeneration = generation;
    const deadline = Date.now() + (timeout || 10_000);
    const entry = { bypassCache };
    entry.promise = (async () => {
      // Only successful credential-free public GETs survive worker restarts.
      const persistent = operation.method === "GET" && operation.ttl > 0;
      if (!bypassCache && persistent) {
        await clearing;
        const cached = await SFUPublicCache.get(key);
        if (cached && generation === startedGeneration && running.get(key) === entry
            && SFUApiOperations.validResponse(operation, cached.response.responseText)) {
          remember(key, cached);
          return { ...cached.response, cacheHit: true };
        }
      }
      const response = await schedule(() => fetchOperation(operation, deadline), priority);
      if (operation.ttl && response.status === 200 && response.ok && generation === startedGeneration
          && running.get(key) === entry && SFUApiOperations.validResponse(operation, response.responseText)) {
        const cached = { expiresAt: Date.now() + operation.ttl, response };
        remember(key, cached);
        if (persistent) await SFUPublicCache.put(key, cached);
      }
      return response;
    })().finally(() => {
      if (running.get(key) === entry) running.delete(key);
    });
    running.set(key, entry);
    return entry.promise;
  }

  function clear() {
    generation++;
    memory.clear();
    running.clear();
    cooldowns.clear();
    clearing = clearing.then(() => SFUPublicCache.clear()).catch(() => {});
    return clearing;
  }

  return { request, clear };
})();
