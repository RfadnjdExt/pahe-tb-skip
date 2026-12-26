// Syncs the shared extension files from the root (Chrome) build into firefox/.
//
// Usage: node sync-firefox.js
//
// Files that are shared between both builds are copied. Firefox-only files
// (firefox/manifest.json and firefox/intercelestial-lift.js) are left alone,
// except that the Firefox manifest version is kept equal to the root version.

'use strict';

const fs = require('fs');
const path = require('path');

const root = __dirname;
const dst = path.join(root, 'firefox');

const SHARED_FILES = [
  'pahe-skip.js',
  'intercelestial-skip.js',
  'paheplus-reload-fix.js',
  'rules.json'
];

for (const name of SHARED_FILES) {
  fs.copyFileSync(path.join(root, name), path.join(dst, name));
}

fs.mkdirSync(path.join(dst, 'icons'), { recursive: true });
for (const name of fs.readdirSync(path.join(root, 'icons'))) {
  const src = path.join(root, 'icons', name);
  if (fs.statSync(src).isFile()) {
    fs.copyFileSync(src, path.join(dst, 'icons', name));
  }
}

const chromeManifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const firefoxManifestPath = path.join(dst, 'manifest.json');
const firefoxManifest = JSON.parse(fs.readFileSync(firefoxManifestPath, 'utf8'));
if (firefoxManifest.version !== chromeManifest.version) {
  firefoxManifest.version = chromeManifest.version;
  fs.writeFileSync(firefoxManifestPath, JSON.stringify(firefoxManifest, null, 2) + '\n');
}

console.log(`firefox/ synced (version ${chromeManifest.version})`);
