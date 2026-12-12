import { readFile } from 'node:fs/promises';
import { packReviews } from './review-insights.mjs';

const input = process.argv[2];
if (!input) throw new Error('Usage: npm run import:reviews -- /path/to/candidate.json');
const data = JSON.parse(await readFile(input, 'utf8'));
await packReviews(data, 'extension/data/rmp');
console.log('Packed review profiles:', Object.keys(data.profiles).length);
