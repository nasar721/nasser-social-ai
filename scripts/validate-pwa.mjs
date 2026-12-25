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
  const iconPath = icon.src.startsWith('/') ? icon.src.slice(1) : icon.src;
  await readFile(`public/${iconPath}`);
}

assert.ok(html.includes('rel="manifest"'), 'HTML must link the web app manifest');
assert.ok(entry.includes('serviceWorker.register'), 'App entry must register the service worker');
assert.ok(entry.includes('import.meta.env.PROD'), 'Service worker registration must be production-only');

assert.ok(worker.includes("request.method !== 'GET'"), 'Worker must not cache non-GET requests');
assert.ok(worker.includes('url.origin !== self.location.origin'), 'Worker must bypass cross-origin requests');
for (const path of ['/api/', '/auth/', '/functions/', '/rest/v1/', '/storage/', '/realtime/']) {
  assert.ok(worker.includes(path), `Worker must bypass private/API path ${path}`);
}
assert.ok(worker.includes("url.pathname.startsWith('/assets/')"), 'Runtime cache must be limited to fingerprinted assets');
assert.ok(worker.includes('private|no-store'), 'Worker must respect private/no-store cache directives');
assert.ok(!worker.includes("'image'"), 'Arbitrary images must not be runtime-cached');

console.log('PWA validation passed: manifest, icon assets, production registration, and cache safety guards.');
