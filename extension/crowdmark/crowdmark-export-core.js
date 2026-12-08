/* Crowdmark export: small dependency-free ZIP writer and DOM discovery. */
(function (root) {
  'use strict';
  const encoder = new TextEncoder();
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  function updateCrc(state, bytes) {
    for (const byte of bytes) state = crcTable[(state ^ byte) & 255] ^ (state >>> 8);
    return state;
  }

  function crc32(bytes) {
    return (updateCrc(0xffffffff, bytes) ^ 0xffffffff) >>> 0;
  }
  function safeName(text, fallback = 'work') {
    return String(text || '').normalize('NFC').replace(/[\x00-\x1f<>:"/\\|?*]/g, '_')
      .replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 110) || fallback;
  }
  function studentUrl(value, kind, base = 'https://app.crowdmark.com/') {
    try {
      const u = new URL(value, base || 'https://app.crowdmark.com/');
      if (kind === 'courses' && /^\/student\/courses\/(?:archived|archive)\/?$/.test(u.pathname)) return '';
      return u.origin === 'https://app.crowdmark.com' &&
        new RegExp('^/student/' + kind + '/[^/]+/?$').test(u.pathname) ? u.origin + u.pathname.replace(/\/$/, '') : '';
    } catch { return ''; }
  }
  function links(doc, kind) {
    const found = new Map();
    const scope = kind === 'assessments' ? doc.querySelector('.student-assessment-list') || doc.querySelector('main') || doc : doc.querySelector('main') || doc;
    for (const a of scope.querySelectorAll('a[href]')) {
      const url = studentUrl(a.getAttribute('href'), kind, doc.baseURI);
      if (!url || /\/(archived|performance)$/.test(url)) continue;
      const title = (a.querySelector('h2, h3, .courses__card-title') || a).textContent.trim().replace(/\s+/g, ' ')
        .replace(/\s+\d+ assessments?.*$/i, '').replace(/Course options menu$/i, '').trim();
      if (!found.has(url)) found.set(url, {url, title: title || decodeURIComponent(url.split('/').pop())});
    }
    return [...found.values()];
  }
  function courseForPage(doc) {
    for (const a of doc.querySelectorAll('.breadcrumb--course-name, .cm-assignment__header-back-link')) {
      const url = studentUrl(a.getAttribute('href'), 'courses', doc.baseURI);
      if (url) return {url, title: doc.querySelector('.breadcrumb--course-name')?.textContent.trim() || 'Course'};
    }
    return null;
  }
  class ZipWriter {
    constructor(limit = 800 * 1024 * 1024) { this.parts = []; this.entries = []; this.size = 0; this.limit = limit; }
    add(name, value) {
      const data = typeof value === 'string' ? encoder.encode(value) : value instanceof Uint8Array ? value : new Uint8Array(value);
      this.append(name, data, data.length, crc32(data));
    }
    async addBlob(name, blob, signal) {
      if (this.size + blob.size > this.limit) throw Error('Archive is too large. Download individual works instead.');
      let crc = 0xffffffff;
      const reader = blob.stream().getReader();
      try {
        while (true) {
          signal?.throwIfAborted();
          const { done, value } = await reader.read();
          if (done) break;
          crc = updateCrc(crc, value);
        }
      } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
      }
      this.append(name, blob, blob.size, (crc ^ 0xffffffff) >>> 0);
    }
    append(name, data, length, crc) {
      const filename = encoder.encode(name);
      if (this.size + length + filename.length + 100 > this.limit) throw Error('Archive is too large. Download individual works instead.');
      if (this.entries.length >= 65534 || filename.length > 65535) throw Error('Too many files in this archive.');
      const header = new Uint8Array(30 + filename.length), v = new DataView(header.buffer);
      v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(6, 0x800, true);
      v.setUint16(12, 33, true); // 1980-01-01; deterministic metadata.
      v.setUint32(14, crc, true); v.setUint32(18, length, true); v.setUint32(22, length, true);
      v.setUint16(26, filename.length, true); header.set(filename, 30);
      this.entries.push({filename, crc, length, offset: this.size});
      this.parts.push(header, data); this.size += header.length + length;
    }
    blob() {
      const central = [];
      for (const e of this.entries) {
        const bytes = new Uint8Array(46 + e.filename.length), v = new DataView(bytes.buffer);
        v.setUint32(0, 0x02014b50, true); v.setUint16(4, 20, true); v.setUint16(6, 20, true);
        v.setUint16(8, 0x800, true); v.setUint16(14, 33, true); v.setUint32(16, e.crc, true);
        v.setUint32(20, e.length, true); v.setUint32(24, e.length, true); v.setUint16(28, e.filename.length, true);
        v.setUint32(42, e.offset, true); bytes.set(e.filename, 46); central.push(bytes);
      }
      const length = central.reduce((sum, p) => sum + p.length, 0), end = new Uint8Array(22), v = new DataView(end.buffer);
      v.setUint32(0, 0x06054b50, true); v.setUint16(8, this.entries.length, true); v.setUint16(10, this.entries.length, true);
      v.setUint32(12, length, true); v.setUint32(16, this.size, true);
      return new Blob([...this.parts, ...central, end], {type: 'application/zip'});
    }
  }
  function bytesToBase64(bytes) {
    if (typeof bytes.toBase64 === 'function') return bytes.toBase64();
    const parts = [];
    for (let index = 0; index < bytes.length; index += 16384) {
      parts.push(String.fromCharCode(...bytes.subarray(index, index + 16384)));
    }
    return btoa(parts.join(''));
  }

  function base64ToBytes(value) {
    if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(value);
    const decoded = atob(value);
    const bytes = new Uint8Array(decoded.length);
    for (let index = 0; index < decoded.length; index++) bytes[index] = decoded.charCodeAt(index);
    return bytes;
  }

  const api = {bytesToBase64, base64ToBytes, crc32, safeName, studentUrl, links, courseForPage, ZipWriter};
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SFUCrowdmarkExport = api;
})(globalThis);
