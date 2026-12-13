import { buildReviewInsights } from './review-insights.mjs';
import { createRequire } from 'node:module';
import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { transform } = require('esbuild');
const dev = process.argv.includes('--dev');
const local = process.argv.includes('--local');
if (local && process.env.SFU_RELEASE_TAG) throw new Error('Local builds cannot be tagged releases');
const root = path.resolve('extension');
const out = path.resolve('dist', dev ? 'development' : local ? 'local' : 'extension');
const manifest = JSON.parse(await readFile(path.join(root, 'manifest.json'), 'utf8'));
const validVersion = version => /^\d+(?:\.\d+){0,3}$/.test(version)
  && version.split('.').every(part => String(Number(part)) === part && Number(part) <= 65535)
  && version.split('.').some(part => Number(part));
if (manifest.manifest_version !== 3 || !validVersion(manifest.version)
    || typeof manifest.description !== 'string' || [...manifest.description].length > 132) {
  throw new Error('Invalid MV3 manifest, version or description');
}
const releaseTag = process.env.SFU_RELEASE_TAG;
if (releaseTag && releaseTag !== `v${manifest.version}`) {
  throw new Error(`Release tag ${releaseTag} does not match manifest version ${manifest.version}`);
}
const refs = [
  manifest.background.service_worker, manifest.action.default_popup, manifest.side_panel.default_path, manifest.options_ui.page,
  ...Object.values(manifest.icons), ...Object.values(manifest.action.default_icon),
  ...manifest.content_scripts.flatMap(({ js, css }) => [...(js || []), ...(css || [])]),
  ...manifest.web_accessible_resources.flatMap(({ resources }) => resources)
];
for (const file of refs) {
  if (typeof file !== 'string' || path.isAbsolute(file) || file.split('/').includes('..')) {
    throw new Error('Invalid manifest resource');
  }
  await readFile(path.join(root, file));
}
async function build(destination) {
  const files = await readdir(root, { recursive: true, withFileTypes: true });
  const reviews = await buildReviewInsights(root, destination, dev || local);
  for (const file of files) {
    if (!file.isFile() || !/\.(?:js|css|html|json|png|txt|svg|woff2?)$/.test(file.name)) continue;
    const input = path.join(file.parentPath, file.name);
    const name = path.relative(root, input);
    if (name.startsWith(path.join("data", "rmp") + path.sep)) continue;
    const output = path.join(destination, name);
    await mkdir(path.dirname(output), { recursive: true });
    if (!name.startsWith('vendor' + path.sep) && file.name.endsWith('.js')) {
      const result = await transform(await readFile(input, 'utf8'), {
        sourcefile: name,
        define: { SFU_PACKAGED_REVIEWS: JSON.stringify(reviews) },
        sourcemap: dev ? 'inline' : false,
        target: 'chrome120',
        minifyWhitespace: !dev,
        minifySyntax: !dev,
        // Classic manifest scripts share names with scripts in the same world.
        minifyIdentifiers: false,
        legalComments: 'inline'
      });
      await writeFile(output, result.code);
    } else {
      await cp(input, output);
    }
  }
}

// The watcher and a manual build can run concurrently. Never delete a directory
// another builder is populating. Retire only complete builds into our own workspace.
await mkdir(path.dirname(out), { recursive: true });
const workspace = await mkdtemp(out + '-build-');
const staged = path.join(workspace, 'next');
try {
  await mkdir(staged);
  await build(staged);
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(out, path.join(workspace, 'previous-' + attempt));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    try {
      await rename(staged, out);
      break;
    } catch (error) {
      // A concurrent build may have finished between the two renames.
      if (!['ENOTEMPTY', 'EEXIST'].includes(error.code) || attempt >= 10) throw error;
    }
  }
} finally {
  await rm(workspace, { recursive: true, force: true, maxRetries: 4 });
}
if (!dev) {
  const archive = path.resolve('dist', `sfu-helper-${manifest.version}${local ? "-local" : ""}.zip`);
  await rm(archive, { force: true });
  execFileSync('zip', ['-q', '-r', archive, '.'], { cwd: out, stdio: 'inherit' });
  execFileSync('unzip', ['-tq', archive], { stdio: 'inherit' });
  console.log(archive);
}
console.log(out);
