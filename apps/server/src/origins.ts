/**
 * Who may write here. With DOHYO_ORIGINS set (`https://a.example,https://b.example`), a page at any other address may only
 * read: its browser is refused before the request is made. Without it every page may, which is fine on one's own computer.
 * This keeps other sites' pages out, not scripts; those meet the limits and the signatures.
 */
import "../../../packages/sdk/src/old-names.ts";
import type { IncomingMessage } from "node:http";

const named = (env = "") => new Set(env.split(",").map((o) => o.trim()).filter(Boolean).map((o) => new URL(o).origin));

/** This computer's own address, as `visitorOf` writes it. The limits for strangers aren't meant for it. */
export const isLocal = (visitor: string) => /^(127\.|0:0:0:0$)/.test(visitor);

/** Where the page is when another machine serves it: the first of DOHYO_ORIGINS. */
export const pageSite = (env = process.env.DOHYO_ORIGINS): string | undefined => [...named(env)][0];

export function mayWrite(req: Pick<IncomingMessage, "method" | "headers">, visitor: string, env = process.env.DOHYO_ORIGINS): boolean {
  const writes = req.method === "OPTIONS" ? req.headers["access-control-request-method"] : req.method;
  const from = req.headers.origin;
  if (writes === "GET" || writes === "HEAD" || writes === undefined || !from) return true;
  const pages = named(env);
  return !pages.size || pages.has(from) || isLocal(visitor) || from.replace(/^https?:\/\//, "") === req.headers.host;
}
