// Writes out/sw.js after a build. It stores every built file, so the app opens with no server and no internet.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const files = readdirSync("out", { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile())
  .map((f) => relative("out", join(f.parentPath, f.name)).replaceAll("\\", "/"))
  .filter((f) => f !== "sw.js" && !/\.txt$|404|_not-found|^dashboard/.test(f))
  .sort();
if (!files.includes("index.html")) throw new Error("out/index.html is missing: run next build first");

const hash = createHash("sha256");
for (const f of files) hash.update(f).update(readFileSync(join("out", f)));
const urls = files.map((f) => (f === "index.html" ? "/" : `/${f}`));

writeFileSync("out/sw.js", `const CACHE = "network-deck-${hash.digest("hex").slice(0, 12)}";
const FILES = ${JSON.stringify(urls)};
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("network-deck-") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const { origin, pathname } = new URL(e.request.url);
  if (e.request.method !== "GET" || origin !== location.origin || pathname.startsWith("/api/") || pathname.startsWith("/dashboard")) return;
  e.respondWith(caches.open(CACHE).then((c) => c.match(e.request, { ignoreSearch: true })).then((hit) => hit ?? fetch(e.request)));
});
`);
console.log(`Offline copy: ${urls.length} files`);
