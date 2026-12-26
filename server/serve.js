// Runs the whole server on any machine with Node: the app, the dashboard and /api. On Vercel this file is not used.
import { readFileSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import chat from "./api/chat.js";
import clip from "./api/clip.js";
import graph from "./api/graph.js";
import mcp from "./api/mcp.js";
import owner from "./api/owner.js";
import pair from "./api/pair.js";
import sync from "./api/sync.js";
import transcribe from "./api/transcribe.js";

const API = { chat, clip, graph, mcp, owner, pair, sync, transcribe };
const METHODS = ["GET", "HEAD", "POST", "PUT", "DELETE", "OPTIONS"];
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json", ".txt": "text/plain; charset=utf-8" };
/** The same headers as on Vercel, from the same file. */
const { headers: [{ headers: rules }] } = JSON.parse(readFileSync(new URL("vercel.json", import.meta.url), "utf8"));
const HEADERS = Object.fromEntries(rules.map((h) => [h.key, h.value]));

/** Every file is read once at the start. An address that is not in this list does not exist, so nothing else on the disk can be asked for. */
const folder = new URL("public/", import.meta.url).pathname, pages = new Map();
for (const f of readdirSync(folder, { recursive: true, withFileTypes: true })) if (f.isFile()) {
  const file = join(f.parentPath, f.name), path = `/${file.slice(folder.length)}`;
  pages.set(path.replace(/^\/index\.html$/, "/").replace(/\.html$/, ""), { body: readFileSync(file), type: TYPES[extname(file)] ?? "application/octet-stream", keep: path.startsWith("/_next/static/") });
}

/** A proxy on this machine or network is believed about who is calling. Anyone else is taken at their own address. */
function caller(req) {
  const near = (req.socket.remoteAddress ?? "").replace(/^::ffff:/, ""), said = String(req.headers["x-forwarded-for"] ?? "").split(",").at(-1).trim();
  return said && /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|f[cd])/.test(near) ? said : near;
}

async function answer(req, res) {
  const url = URL.parse(req.url, "http://server");
  for (const [k, v] of Object.entries(HEADERS)) res.setHeader(k, v);
  if (!url || !METHODS.includes(req.method)) { res.writeHead(400); return void res.end(); }
  const name = url.pathname.match(/^\/api\/([a-z]+)$/)?.[1];
  if (name && Object.hasOwn(API, name)) {
    const left = new AbortController(), headers = new Headers();
    res.on("close", () => left.abort());
    for (const [k, v] of Object.entries(req.headers)) headers.set(k, String(v));
    headers.set("x-forwarded-for", caller(req));
    const body = req.method === "GET" || req.method === "HEAD" ? {} : { body: Readable.toWeb(req), duplex: "half" };
    const response = await API[name].fetch(new Request(url, { method: req.method, headers, signal: left.signal, ...body }));
    response.headers.forEach((v, k) => res.setHeader(k, v));
    res.writeHead(response.status);
    return response.body ? pipeline(Readable.fromWeb(response.body), res) : void res.end();
  }
  const page = req.method === "GET" || req.method === "HEAD" ? pages.get(url.pathname) : undefined;
  if (!page) { res.writeHead(404, { "Content-Type": "text/plain" }); return void res.end("Not found"); }
  res.writeHead(200, { "Content-Type": page.type, "Content-Length": page.body.length, "Cache-Control": page.keep ? "public, max-age=31536000, immutable" : "no-cache" });
  res.end(req.method === "HEAD" ? undefined : page.body);
}

const server = createServer((req, res) => answer(req, res).catch((e) => {
  // Someone closing the page part-way is not a fault.
  if (e.code !== "ERR_STREAM_PREMATURE_CLOSE" && e.name !== "AbortError") console.error(e);
  if (!res.headersSent) res.writeHead(500);
  res.end();
}));
server.listen(Number(process.env.PORT ?? 8080), process.env.HOST ?? "127.0.0.1", () => console.log(`Whisdeck is running on port ${server.address().port}`));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => process.exit(0));
