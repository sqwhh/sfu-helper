import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

const bucketCount = 64;

// Keep the panel's schema, omitting pipeline diagnostics and undisplayed scores.
function compact(record) {
  if (!record) return null;
  const { status, evidenceLevel, analyzedReviewCount, summary } = record;
  const result = { status, evidenceLevel, analyzedReviewCount, summary };
  for (const key of ['strengths', 'weaknesses']) {
    if (Array.isArray(record[key]) && record[key].length) {
      result[key] = record[key].filter(Boolean).map(({ label, supportingReviews }) => ({ label, supportingReviews }));
    }
  }
  if (Array.isArray(record.mixedOpinions) && record.mixedOpinions.length) {
    result.mixedOpinions = record.mixedOpinions.filter(Boolean).map(
      ({ aspect, label, positive, mixed, negative }) => ({ aspect, label, positive, mixed, negative }));
  }
  const metrics = {};
  for (const [key, metric] of Object.entries(record.characteristics || {})) {
    if (metric?.displayScore == null) continue;
    metrics[key] = { mentions: metric.mentions, displayScore: metric.displayScore };
  }
  if (Object.keys(metrics).length) result.characteristics = metrics;
  return result;
}

function releasable(data) {
  return !data.preview && data.runComplete === true;
}

export async function packReviews(data, folder) {
  if (data.schemaVersion !== 1 || !data.profiles || Array.isArray(data.profiles)
      || typeof data.profiles !== 'object') throw new Error('Unsupported RMP analysis export');
  const buckets = Array.from({ length: bucketCount }, () => ({}));
  for (const [id, record] of Object.entries(data.profiles)) {
    if (!/^[1-9]\d*$/.test(id) || String(record?.professorId) !== id) continue;
    const courses = Object.fromEntries(Object.entries(record.courses || {}).map(([code, course]) => [code, compact(course)]));
    buckets[Number(id) % bucketCount][id] = { professorId: id, overall: compact(record.overall), courses };
  }
  await mkdir(folder, { recursive: true });
  for (const [index, bucket] of buckets.entries()) {
    await writeFile(path.join(folder, index + '.bin'), gzipSync(JSON.stringify(bucket), { level: 9 }));
  }
  const metadata = { bucketCount, runComplete: data.runComplete === true, preview: Boolean(data.preview) };
  await writeFile(path.join(folder, 'index.json'), JSON.stringify(metadata) + '\n');
}

export async function buildReviewInsights(root, out, local) {
  const source = path.join(root, 'data/rmp');
  const folder = path.join(out, 'data/rmp');
  for (const file of local ? ['candidate.json', 'preview.json', 'index.json'] : ['candidate.json', 'index.json']) {
    let data;
    try {
      data = JSON.parse(await readFile(path.join(source, file), 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    if (!local && !releasable(data)) {
      console.warn('Skipping incomplete or preview RMP analysis export');
      return false;
    }
    if (file === 'index.json') {
      if (data.bucketCount !== bucketCount) throw new Error('Unsupported RMP bucket count');
      await mkdir(folder, { recursive: true });
      for (let i = 0; i < bucketCount; i++) {
        await copyFile(path.join(source, i + '.bin'), path.join(folder, i + '.bin'));
      }
    } else {
      await packReviews(data, folder);
    }
    return true;
  }
  return false;
}
