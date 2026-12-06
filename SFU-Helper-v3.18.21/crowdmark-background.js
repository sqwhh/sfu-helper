/* Cross-origin scan bytes only. Keep this separate from the existing SFU proxy. */
'use strict';
function crowdmarkAssetUrl(raw) {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && !u.username && !u.password &&
      (u.hostname === 'app.crowdmark.com' || u.hostname.endsWith('.crowdmark.com') ||
       u.hostname.endsWith('.cloudfront.net') || u.hostname.endsWith('.amazonaws.com'));
  } catch { return false; }
}
async function crowdmarkImageBytes(raw) {
  if (!crowdmarkAssetUrl(raw)) throw Error('Unsupported scan host.');
  const response = await fetch(raw, {credentials: 'omit', signal: AbortSignal.timeout(30000), redirect: 'follow'});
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
  let binary = '';
  for (let i = 0; i < bytes.length; i += 16384) binary += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return {ok: true, dataUrl: 'data:' + mime + ';base64,' + btoa(binary)};
}
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type !== 'SFU_CROWD_IMAGE') return;
  let allowed = false;
  try { allowed = new URL(sender.url || '').origin === 'https://app.crowdmark.com'; } catch {}
  if (!allowed) { respond({ok: false, error: 'Crowdmark sender required.'}); return; }
  crowdmarkImageBytes(message.url).then(respond, error => respond({ok: false, error: error.message}));
  return true;
});

