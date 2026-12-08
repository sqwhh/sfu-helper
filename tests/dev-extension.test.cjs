'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { prepareDevExtension } = require('../scripts/dev-extension.cjs');

test('Development refreshes a legacy unpacked installation with real extension files', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sfu-helper-dev-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, 'extension');
  const legacy = path.join(root, 'SFU-Helper-v3.18.21');
  const manifest = path.join(source, 'manifest.json');
  const script = path.join(source, 'sites', 'room-links.js');
  fs.mkdirSync(path.dirname(script), { recursive: true });
  fs.writeFileSync(manifest, '{"manifest_version":3}');
  fs.writeFileSync(script, '// version 1');

  assert.equal(prepareDevExtension(source, legacy), source);
  fs.mkdirSync(legacy);
  fs.symlinkSync(manifest, path.join(legacy, 'manifest.json'), 'file');
  fs.symlinkSync(path.dirname(script), path.join(legacy, 'sites'), 'junction');

  assert.equal(prepareDevExtension(source, legacy), legacy);
  assert.ok(fs.lstatSync(path.join(legacy, 'manifest.json')).isFile());
  assert.ok(fs.lstatSync(path.join(legacy, 'sites')).isDirectory());
  const installedScript = path.join(legacy, 'sites', 'room-links.js');
  assert.equal(fs.readFileSync(installedScript, 'utf8'), '// version 1');

  fs.writeFileSync(script, '// version 2');
  assert.equal(fs.readFileSync(installedScript, 'utf8'), '// version 1');
  assert.equal(prepareDevExtension(source, legacy), legacy);
  assert.equal(fs.readFileSync(installedScript, 'utf8'), '// version 2');
});
