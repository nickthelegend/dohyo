/** Serves the built web app from the same port as the API, so the whole product is one process and one URL. */
import { createReadStream, existsSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { createGzip } from "node:zlib";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
  ".mp4": "video/mp4",
};
const TEXT = new Set([".html", ".js", ".css", ".json", ".svg"]);

/**
 * The file to answer a GET with, or null if it belongs to the API. A real file wins; a page address (a browser
 * asking for HTML) gets index.html, because the app does its own routing, and so does `/` for anyone. `/api/…` is
 * always the API.
 */
export function pick(dist: string, path: string, accept: string): string | null {
  if (path === "/api" || path.startsWith("/api/")) return null;
  const root = resolve(dist);
  let name: string;
  try {
    name = decodeURIComponent(path);
  } catch {
    return null;
  }
  const file = resolve(join(root, name));
  if ((file === root || file.startsWith(root + sep)) && !name.includes("\0") && existsSync(file) && statSync(file).isFile()) return file;
  return path === "/" || accept.includes("text/html") ? join(root, "index.html") : null;
}

/** Answers with a file from the web build. Returns false when the request is for the API. */
export function serveWeb(dist: string, path: string, req: IncomingMessage, res: ServerResponse): boolean {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  const file = pick(dist, path, String(req.headers.accept ?? ""));
  if (!file) return false;
  const ext = extname(file);
  const zip = TEXT.has(ext) && String(req.headers["accept-encoding"] ?? "").includes("gzip");
  res.writeHead(200, {
    "Content-Type": TYPES[ext] ?? "application/octet-stream",
    // Built files carry a hash in their name; everything else is checked again each time.
    "Cache-Control": path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : ext === ".html" ? "no-cache" : "public, max-age=3600",
    ...(zip ? { "Content-Encoding": "gzip", Vary: "Accept-Encoding" } : {}),
  });
  if (req.method === "HEAD") res.end();
  else if (zip) createReadStream(file).pipe(createGzip()).pipe(res);
  else createReadStream(file).pipe(res);
  return true;
}
