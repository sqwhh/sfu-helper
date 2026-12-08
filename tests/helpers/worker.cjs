'use strict';

const { context } = require('./runtime.cjs');

const featureSender = {
  id: 'sfu-fixture', url: 'https://coursys.sfu.ca/browse/', origin: 'https://coursys.sfu.ca',
  tab: { id: 1 }, frameId: 0, documentId: 'fixture'
};
const extensionSender = {
  id: 'sfu-fixture', url: 'chrome-extension://test/settings.html', origin: 'chrome-extension://test'
};

function worker() {
  const runtime = context();
  let handleMessage;
  let academic = {};
  const publicCache = new Map();
  const chrome = runtime.c.chrome;
  chrome.runtime.id = featureSender.id;
  chrome.runtime.onStartup = { addListener() {} };
  chrome.runtime.onMessage.addListener = listener => { handleMessage = listener; };
  chrome.tabs.onRemoved = { addListener() {} };
  runtime.c.self = { addEventListener() {} };
  runtime.c.importScripts = (...files) => {
    for (const file of files) runtime.load(file);
    runtime.c.SFUAcademicStore = {
      read: async () => structuredClone(academic),
      write: async value => { academic = structuredClone(value); }
    };
    runtime.c.SFUPublicCache = {
      get: async key => publicCache.get(key),
      put: async (key, value) => publicCache.set(key, value),
      clear: async () => publicCache.clear()
    };
  };
  runtime.load('background.js');
  return {
    ...runtime,
    send(message, sender = featureSender) {
      return new Promise(resolve => {
        if (!handleMessage(message, sender, resolve)) resolve(undefined);
      });
    }
  };
}

module.exports = { worker, featureSender, extensionSender };
