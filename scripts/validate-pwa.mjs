import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [manifestText, worker, html, entry] = await Promise.all([
  readFile('public/manifest.webmanifest', 'utf8'),
  readFile('public/sw.js', 'utf8'),
  readFile('index.html', 'utf8'),
  readFile('src/main.tsx', 'utf8'),
]);

const manifest = JSON.parse(manifestText);
assert.equal(manifest.display, 'standalone', 'PWA must use standalone display mode');
assert.ok(manifest.name && manifest.short_name, 'Manifest must include app names');
assert.ok(manifest.start_url && manifest.scope, 'Manifest must define start_url and scope');
assert.ok(Array.isArray(manifest.icons) && manifest.icons.length > 0, 'Manifest must define icons');

for (const icon of manifest.icons) {
  assert.ok(icon.src && icon.type, 'Each icon needs src and type');
  await readFile(`public/${icon.src.replace(/^\\//, '')}`);
}

assert.match(html, /rel=["']manifest["']/, 'HTML must link the web app manifest');
assert.match(entry, /serviceWorker\\.register/, 'App entry must register the service worker');
assert.match(entry, /import\\.meta\\.env\\.PROD/, 'Service worker registration must be production-only');

assert.match(worker, /request\\.method !== ['"]GET['"]/, 'Worker must not cache non-GET requests');
assert.match(worker, /url\\.origin !== self\\.location\\.origin/, 'Worker must bypass cross-origin requests');
for (const path of ['/api/', '/auth/', '/functions/', '/rest/v1/', '/storage/', '/realtime/']) {
  assert.ok(worker.includes(path), `Worker must bypass private/API path ${path}`);
}
assert.match(worker, /url\\.pathname\\.startsWith\\('\\/assets\\/'\\)/, 'Runtime cache must be limited to fingerprinted assets');
assert.match(worker, /private\\|no-store/, 'Worker must respect private/no-store cache directives');
assert.doesNotMatch(worker, /request\\.destination\\].*image/, 'Arbitrary images must not be runtime-cached');

console.log('PWA validation passed: manifest, icon assets, production registration, and cache safety guards.');
