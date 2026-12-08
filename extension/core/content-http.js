"use strict";

function sendRuntimeMessageCompat(message, callback) {
  try {
    const done = typeof callback === "function" ? callback : () => {};
    let callbackCalled = false;

    const wrappedCallback = (response) => {
      callbackCalled = true;
      const runtimeError = chrome?.runtime?.lastError;
      if (runtimeError) {
        done(null, runtimeError);
        return;
      }
      done(response, null);
    };

    const maybePromise = chrome.runtime.sendMessage(message, wrappedCallback);
    if (maybePromise && typeof maybePromise.then === "function") {
      maybePromise.then((response) => {
        if (!callbackCalled) done(response, null);
      }).catch((error) => {
        if (!callbackCalled) done(null, error);
      });
    }
  } catch (error) {
    if (typeof callback === "function") callback(null, error);
  }
}

function requestThroughWorker(details) {
  const timeoutMs = Number(details && details.timeout) > 0 ? Number(details.timeout) : 0;
  let settled = false;
  let timer = null;

  const finish = (kind, payload) => {
    if (settled) return;
    settled = true;
    if (timer) clearTimeout(timer);

    if (kind === "timeout") {
      if (typeof details.ontimeout === "function") details.ontimeout(payload);
      else if (typeof details.onerror === "function") details.onerror(payload);
      return;
    }

    if (kind === "error") {
      if (typeof details.onerror === "function") details.onerror(payload);
      return;
    }

    if (typeof details.onload === "function") details.onload(payload);
  };

  if (timeoutMs) {
    timer = setTimeout(() => {
      finish("timeout", { status: 0, responseText: "", finalUrl: details.url || "" });
    }, timeoutMs + 1500);
  }

  const get = details.operation ? null : SFUApiOperations.getOperation(details.url);
  sendRuntimeMessageCompat({
    type: details.operation ? "SFU_RMP_GRAPHQL" : "SFU_PUBLIC_GET",
    operation: details.operation || get?.kind,
    variables: details.variables,
    url: get?.url,
    timeout: Math.min(30000, Math.ceil(timeoutMs)),
    priority: details.priority === 0 ? 0 : 1,
    bypassCache: details.bypassCache === true
  }, (response, error) => {
    if (error) {
      finish("error", { status: 0, responseText: "", finalUrl: details.url || "", error: String(error && error.message ? error.message : error) });
      return;
    }

    if (!response || response.timedOut) {
      finish("timeout", { status: 0, responseText: "", finalUrl: details.url || "" });
      return;
    }

    if (response.error) {
      finish("error", { status: response.status || 0, responseText: response.responseText || "", finalUrl: response.finalUrl || details.url || "", error: response.error });
      return;
    }

    finish("load", {
      status: response.status || 0,
      responseText: response.responseText || "",
      finalUrl: response.finalUrl || details.url || "",
      responseHeaders: response.responseHeaders || ""
    });
  });
}
