#!/usr/bin/env node
/**
 * ARMORED ARENA — local preview of the static export.
 *
 * Serves `out/` the way GitHub Pages would: directory-index resolution,
 * trailing-slash redirects and a 404.html fallback. No dependencies.
 *
 *   node scripts/serve-static.mjs            # http://127.0.0.1:4173
 *   BASE_PATH=/armored-arena PORT=4173 node scripts/serve-static.mjs
 */
import { createServer } from "node:http";
import { createReadStream, existsSync, statSync } from "node:fs";
import { extname, join, normalize, resolve } from "node:path";

const ROOT = resolve(process.cwd(), "out");
const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || "127.0.0.1";
const BASE_PATH = (process.env.BASE_PATH || "").replace(/\/+$/, "");

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".mp3": "audio/mpeg",
  ".webm": "video/webm",
};

function send(res, status, filePath) {
  res.writeHead(status, { "Content-Type": TYPES[extname(filePath)] ?? "application/octet-stream" });
  createReadStream(filePath).pipe(res);
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
  let pathname = decodeURIComponent(url.pathname);

  if (BASE_PATH && pathname.startsWith(BASE_PATH)) pathname = pathname.slice(BASE_PATH.length) || "/";
  const target = normalize(join(ROOT, pathname));
  if (!target.startsWith(ROOT)) {
    res.writeHead(403).end("Forbidden");
    return;
  }

  if (existsSync(target) && statSync(target).isFile()) return send(res, 200, target);
  if (existsSync(join(target, "index.html"))) return send(res, 200, join(target, "index.html"));

  const notFound = join(ROOT, "404.html");
  if (existsSync(notFound)) return send(res, 404, notFound);
  res.writeHead(404, { "Content-Type": "text/plain" }).end("Not found");
});

if (!existsSync(join(ROOT, "index.html"))) {
  console.error(`No static build at ${ROOT}. Run \`npm run build\` first.`);
  process.exit(1);
}

server.listen(PORT, HOST, () => {
  console.log(`ARMORED ARENA static preview → http://${HOST}:${PORT}${BASE_PATH}/`);
});
