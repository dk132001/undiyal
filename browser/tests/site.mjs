import assert from "node:assert/strict";
import { createReadStream, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(fileURLToPath(new URL("../out/", import.meta.url)));
assert.ok(
  statSync(resolve(root, "index.html")).isFile(),
  "Build frontend/out first",
);
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".wasm": "application/wasm",
  ".css": "text/css",
  ".woff2": "font/woff2",
};
export const server = createServer((req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  const file = resolve(root, path.slice("/undiyal/".length) || "index.html");
  if (
    req.method !== "GET" ||
    !path.startsWith("/undiyal/") ||
    !file.startsWith(root + sep) ||
    !statSync(file, { throwIfNoEntry: false })?.isFile()
  ) {
    res.writeHead(404).end();
    return;
  }
  res.setHeader(
    "Content-Type",
    types[extname(file)] || "application/octet-stream",
  );
  createReadStream(file).pipe(res);
});
