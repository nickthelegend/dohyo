/** The hosted page and its server as this computer can stand in for them: the built folder as Vercel serves it, and a proxy as Traefik is one. */
import { existsSync, readFileSync, statSync } from "node:fs";
import { request, type RequestListener } from "node:http";
import { extname, join, normalize } from "node:path";

const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".woff2": "font/woff2", ".wasm": "application/wasm" };

/** As deploy/vercel.json has it: a file if there is one, the app for every other address. */
export const pageOf = (dir: string): RequestListener => {
  if (!existsSync(join(dir, "index.html"))) throw new Error(`There is no built page in ${dir}. deploy/page.sh makes one.`);
  return (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url!, "http://x").pathname));
    const file = join(dir, path);
    const real = file.startsWith(dir) && existsSync(file) && statSync(file).isFile();
    if (!real && /^\/(assets|art)\//.test(path)) return void res.writeHead(404).end();
    const at = real ? file : join(dir, "index.html");
    res.writeHead(200, { "Content-Type": TYPES[extname(at)] ?? "application/octet-stream" }).end(readFileSync(at));
  };
};

/** An address kept for examples: the server has to take us for a stranger. */
export const VISITOR = "203.0.113.7";
/** Adds the address it saw to whatever a visitor claims. */
export const proxyTo = (port: number): RequestListener => (req, res) => {
  const on = request({ host: "127.0.0.1", port, path: req.url, method: req.method, headers: { ...req.headers, "x-forwarded-for": `1.1.1.1, ${VISITOR}` } }, (r) => {
    res.writeHead(r.statusCode!, r.headers);
    r.pipe(res);
  });
  on.on("error", () => res.destroy());
  res.on("close", () => on.destroy());
  req.pipe(on);
};
