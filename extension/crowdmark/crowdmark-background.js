/* Cross-origin scan bytes only. Keep this separate from the existing SFU proxy. */
'use strict';
function crowdmarkAssetUrl(raw) {
  try {
    if (typeof raw !== "string" || raw.length > 8192) return false;
    const u = new URL(raw);
    return u.protocol === 'https:' && !u.port && !u.username && !u.password &&
      (u.hostname === 'app.crowdmark.com' || u.hostname.endsWith('.crowdmark.com') ||
       u.hostname.endsWith('.cloudfront.net') || u.hostname.endsWith('.amazonaws.com'));
  } catch { return false; }
}
async function crowdmarkImageBytes(raw) {
  if (!crowdmarkAssetUrl(raw)) throw Error('Unsupported scan host.');
  const response = await fetch(raw, {credentials: 'omit', signal: AbortSignal.timeout(30000), redirect: 'error', referrerPolicy: 'no-referrer'});
  if (!response.ok || !crowdmarkAssetUrl(response.url)) throw Error('Could not fetch scan (' + response.status + ').');
  const mime = (response.headers.get('content-type') || '').split(';')[0].trim();
  if (!/^image\/(png|jpeg|webp|gif|avif|bmp)$/i.test(mime)) throw Error('The scan URL did not return an image.');
  const limit = 32 * 1024 * 1024, chunks = []; let size = 0;
  if (Number(response.headers.get('content-length')) > limit) throw Error('Scan exceeds 32 MB.');
  const reader = response.body.getReader();
  try {
    for (;;) {
      const {done, value} = await reader.read(); if (done) break;
      size += value.length;
      if (size > limit) { await reader.cancel(); throw Error('Scan exceeds 32 MB.'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const part of chunks) { bytes.set(part, offset); offset += part.length; }
  return {ok: true, dataUrl: 'data:' + mime + ';base64,' + SFUCrowdmarkExport.bytesToBase64(bytes)};
}
