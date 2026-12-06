(function () {
  'use strict';
  if (globalThis.SFURoomLinks) return;
  const KEY = 'course-rmp-helper-v2:settings';
  const CLASS = 'sfu-room-map-link';
  // Restrict ordinary page text to SFU building codes, so CMPT 201, dates,
  // grades and class numbers never become room links.
  const CODES = 'TASC[12]|SSCB|SSCC|SSCK|SSCP|SRYE|SRYC|SEGAL|SECB|SUR|SWH|WMC|ASB|BLU|RCB|MBC|EDB|SSC|SSB|SCC|HCC|HC|AQ|ARTS|GCA|DFA|DAC|HAL|LIB|LDC|GYM|SMH|TC|SH|C|B|K|P';
  const PATTERN = new RegExp(`\\b(${CODES})[ \\u00a0-]*(\\d{3,5}(?:\\.\\d+)?[A-Z]?)(?![\\w.])|\\b(RCBIMAGTH|GYM_[A-D])\\b`, 'gi');
  const SKIP = 'a,button,input,textarea,select,option,script,style,noscript,code,pre,svg,[contenteditable]:not([contenteditable="false"]),[data-sfu-helper-ui],[data-sfu-share-ui]';
  let enabled = true;
  let timer;
  let observer;

  function queryFor(match) {
    // Images Theatre is room RCB 7200 in Facilities' map inventory.
    // GYM_A/B are exam subdivisions absent from that inventory: show the LDC
    // building instead of sending a room query that cannot be resolved.
    if (match[3]) return match[3].toUpperCase() === 'RCBIMAGTH' ? 'RCB 7200' : 'LDC';
    const code = match[1].toUpperCase();
    const aliases = { SUR: 'SRYC', HC: 'HCC', SSCB: 'B', SSCC: 'C', SSCK: 'K', SSCP: 'P' };
    return `${aliases[code] || code} ${match[2].toUpperCase()}`;
  }

  function makeLink(text, query) {
    const link = document.createElement('a');
    link.className = CLASS;
    link.textContent = text;
    link.href = `https://roomfinder.sfu.ca/apps/sfuroomfinder_web/?q=${encodeURIComponent(query)}`;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.title = /^GYM_[A-D]$/i.test(text)
      ? `Show ${text} building on the SFU campus map (Lorne Davies Complex)`
      : `Show ${query} on the SFU campus map`;
    link.setAttribute('aria-label', link.title);
    // Keep the source text available to schedule parsers and screenshot export.
    // Do not mark the room as helper UI: those parsers intentionally remove it.
    for (const type of ['pointerdown', 'mousedown', 'keydown', 'keyup']) {
      link.addEventListener(type, event => event.stopPropagation());
    }
    for (const type of ['click', 'auxclick']) {
      link.addEventListener(type, event => {
        if (type === 'auxclick' && event.button !== 1) return;
        // mySchedule wraps section details in a selection label. Cancel its
        // default activation as well as its bubbling click handler.
        event.preventDefault();
        event.stopPropagation();
        window.open(link.href, '_blank', 'noopener,noreferrer');
      });
    }
    return link;
  }

  function mount() {
    if (!document.body) return;
    observer?.disconnect();
    try {
      if (!enabled) {
        document.querySelectorAll(`.${CLASS}`).forEach(link => link.replaceWith(document.createTextNode(link.textContent)));
        return;
      }
      // Take a snapshot before replacing nodes. This preserves native elements,
      // listeners, line breaks, dates and separate exam/lecture locations.
      const walker = document.createTreeWalker(document.body, 4);
      const nodes = [];
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (!node.parentElement || node.parentElement.closest(SKIP)) continue;
        PATTERN.lastIndex = 0;
        if (PATTERN.test(node.nodeValue || '')) nodes.push(node);
      }
      for (const node of nodes) {
        const text = node.nodeValue;
        const fragment = document.createDocumentFragment();
        let end = 0;
        PATTERN.lastIndex = 0;
        for (const match of text.matchAll(PATTERN)) {
          fragment.append(document.createTextNode(text.slice(end, match.index)), makeLink(match[0], queryFor(match)));
          end = match.index + match[0].length;
        }
        fragment.append(document.createTextNode(text.slice(end)));
        node.replaceWith(fragment);
      }
    } finally {
      observer?.observe(document.body, { childList: true, subtree: true, characterData: true });
    }
  }

  function apply(settings) {
    const host = location.hostname;
    const feature = host === 'myschedule.erp.sfu.ca' ? 'rmpMyScheduleEnabled'
      : /^(go\.sfu\.ca|sims\.erp\.sfu\.ca)$/.test(host) ? 'rmpGoSfuEnabled'
      : host === 'coursys.sfu.ca' ? 'rmpCourSysEnabled'
      : /outlines\.html/.test(location.pathname) ? 'rmpOutlinesEnabled' : 'rmpCalendarEnabled';
    enabled = settings?.helperEnabled !== false && settings?.[feature] !== false;
    mount();
  }

  function start() {
    observer = new MutationObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(mount, 160);
    });
    chrome.storage.local.get(KEY).then(data => apply(data[KEY])).catch(() => mount());
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[KEY]) apply(changes[KEY].newValue);
    });
  }
  globalThis.SFURoomLinks = { mount };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
