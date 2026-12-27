import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const [manifestText, worker, html, entry] = await Promise.all([
  readFile('public/manifest.webmanifest', 'utf8'),
  readFile('public/sw.js', 'utf8'),
  readFile('index.html', 'utf8'),
  readFile('src/main.tsx', 'utf8'),
]);
const manifest = JSON.parse(manifestText);
assert.equal(manifest.display, 'standalone');
assert.ok(manifest.name && manifest.short_name);
assert.ok(manifest.start_url && manifest.scope);
assert.ok(Array.isArray(manifest.icons) && manifest.icons.length > 0);
for (const icon of manifest.icons) {
  assert.ok(icon.src && icon.type);
  await readFile(`public/${icon.src.startsWith('/') ? icon.src.slice(1) : icon.src}`);
}
for (const [size, path] of [[192, 'public/icons/icon-192.png'], [512, 'public/icons/icon-512.png']]) {
  const png = await readFile(path);
  assert.equal(png.toString('hex', 0, 8), '89504e470d0a1a0a', `${path} must be PNG`);
  assert.equal(png.readUInt32BE(16), size);
  assert.equal(png.readUInt32BE(20), size);
}
assert.ok(manifest.icons.some((icon) => icon.sizes === '192x192' && icon.type === 'image/png'));
assert.ok(manifest.icons.some((icon) => icon.sizes === '512x512' && icon.type === 'image/png'));
assert.ok(html.includes('rel="manifest"'));
// Accept formatting across lines while still requiring a real register() call.
assert.match(entry, /serviceWorker\\s*\\.register\\s*\\(/);
assert.ok(entry.includes('import.meta.env.PROD'));
assert.ok(worker.includes("request.method !== 'GET'"));
assert.ok(worker.includes('url.origin !== self.location.origin'));
for (const path of ['/api/', '/auth/', '/functions/', '/rest/v1/', '/storage/', '/realtime/']) assert.ok(worker.includes(path));
assert.ok(worker.includes("url.pathname.startsWith('/assets/')"));
assert.ok(worker.includes('private|no-store'));
assert.ok(!worker.includes("'image'"));
console.log('PWA validation passed: manifest, PNG/SVG icons, production registration, and cache safety.');
