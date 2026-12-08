import { readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

for (const root of ['extension', 'scripts', 'tests', '.github/tests']) {
  for (const file of readdirSync(root, { recursive: true })) {
    if (!/\.(?:c?js|mjs)$/.test(file) || file.startsWith('vendor/')) continue;
    execFileSync(process.execPath, ['--check', path.join(root, file)], { stdio: 'inherit' });
  }
}
