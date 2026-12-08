import { createRequire } from 'node:module';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { transform } = require('esbuild');
const dev = process.argv.includes('--dev');
const root = path.resolve('extension');
const out = path.resolve('dist', dev ? 'development' : 'extension');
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
  manifest.background.service_worker, manifest.action.default_popup, manifest.options_ui.page,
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
const files = await readdir(root, { recursive: true, withFileTypes: true });
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
for (const file of files) {
  if (!file.isFile() || !/\.(?:js|css|html|json|png|txt|svg|woff2?)$/.test(file.name)) continue;
  const input = path.join(file.parentPath, file.name);
  const name = path.relative(root, input);
  const output = path.join(out, name);
  await mkdir(path.dirname(output), { recursive: true });
  if (!name.startsWith('vendor' + path.sep) && file.name.endsWith('.js')) {
    const result = await transform(await readFile(input, 'utf8'), {
      sourcefile: name,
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
if (!dev) {
  const archive = path.resolve('dist', `sfu-helper-${manifest.version}.zip`);
  await rm(archive, { force: true });
  execFileSync('zip', ['-q', '-r', archive, '.'], { cwd: out, stdio: 'inherit' });
  execFileSync('unzip', ['-tq', archive], { stdio: 'inherit' });
  console.log(archive);
}
console.log(out);
