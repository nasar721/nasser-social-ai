import { readFile, access } from "node:fs/promises";

const manifest = JSON.parse(await readFile(new URL("../public/manifest.webmanifest", import.meta.url), "utf8"));
const sw = await readFile(new URL("../public/sw.js", import.meta.url), "utf8");
const checks = [
  ["manifest has standalone display", manifest.display === "standalone"],
  ["manifest scope is root", manifest.scope === "/"],
  ["manifest has an icon", Array.isArray(manifest.icons) && manifest.icons.length > 0],
  ["icon is local SVG", manifest.icons?.some((icon) => icon.src === "/icons/nasser-icon.svg" && icon.type === "image/svg+xml")],
  ["service worker uses a versioned shell cache", sw.includes('const CACHE_NAME = "nasser-social-ai-shell-v1"')],
  ["service worker excludes API and auth paths", ["/auth/", "/rest/v1/", "/functions/v1/", "/storage/v1/"].every((prefix) => sw.includes(prefix))],
  ["service worker caches only static asset destinations", ["script", "style", "font", "image"].every((kind) => sw.includes(`"${kind}"`))],
  ["service worker does not intercept non-GET requests", sw.includes('if (request.method !== "GET") return;')],
];
await access(new URL("../public/icons/nasser-icon.svg", import.meta.url));
for (const [name, ok] of checks) console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
if (checks.some(([, ok]) => !ok)) process.exitCode = 1;
