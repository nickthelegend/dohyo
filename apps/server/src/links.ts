/** The routes of shared links: `/picture/clash/12.jpg`, `/page/clash/12` for a chat's reader, and the tags in the app's own page. */
import { readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { Pictures, markOf } from "./pictures.ts";
import { GENERAL, linkOf, shared, smallPage, withTags, type Kind, type Known, type Shared, type Tags } from "./share.ts";
import { refuse } from "./social/errors.ts";

export interface LinkSetup {
  known: Known;
  pictures: Pictures;
  /** Whether the lists are read. */
  ready: () => boolean;
  /** Refuses whoever asks too much: `draw` for a picture that isn't there yet. */
  often: (req: IncomingMessage, what: "read" | "draw") => void;
  /** Where the page is, if not here. */
  page?: string;
}
const PICTURE = /^\/picture\/(clash|squads|rooms)\/(\d{1,12})(?:-([0-9a-f]{12}))?\.jpg$/;

export class Links {
  constructor(private readonly o: LinkSetup) {}

  private find(kind: Kind, id: string) {
    if (!this.o.ready()) refuse("STARTING", "This server is still reading the fights. Try again in a few seconds.", { retryAfter: 5 });
    return shared(this.o.known, kind, id);
  }
  private tags = (s: Shared | null): Tags => (s ? { ...s, picture: `/picture${s.path}-${markOf(s.plan)}.jpg` } : GENERAL);
  /** The site the page is on, for the full addresses that chats ask for. */
  private site(req: IncomingMessage) {
    if (this.o.page) return this.o.page;
    const proto = String(req.headers["x-forwarded-proto"] ?? "http").split(",")[0].trim();
    return `${proto === "https" ? "https" : "http"}://${req.headers.host ?? "localhost"}`;
  }

  /** Answers a picture or a chat reader's page. False if it is neither. */
  async handle(req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
    if (req.method !== "GET" && req.method !== "HEAD") return false;
    const p = PICTURE.exec(path);
    if (p) {
      this.o.often(req, "read");
      const s = (await this.find(p[1] as Kind, String(Number(p[2])))) ?? refuse("NOT_FOUND", "There is nothing here.");
      const jpg = await this.o.pictures.get({ id: `${p[1]}-${p[2]}`, plan: s.plan, final: s.final }, () => this.o.often(req, "draw"));
      // Under its full name it never changes. A day is enough, so that a name taken back doesn't stay for good.
      const kept = s.final && p[3] === markOf(s.plan) ? 86_400 : 60;
      res.writeHead(200, { "Content-Type": "image/jpeg", "Content-Length": jpg.length, "Access-Control-Allow-Origin": "*", "Cache-Control": `public, max-age=${kept}, s-maxage=${kept}` });
      res.end(req.method === "HEAD" ? undefined : jpg);
      return true;
    }
    if (!path.startsWith("/page/")) return false;
    const at = linkOf(path.slice(5));
    if (!at) return false;
    this.o.often(req, "read");
    this.html(req, res, smallPage(this.tags(await this.find(...at)), this.site(req)));
    return true;
  }

  /** The app's own page for a fight, squad or room, with that link's tags. False for every other address. */
  async inPage(req: IncomingMessage, res: ServerResponse, path: string, dist: string): Promise<boolean> {
    if ((req.method !== "GET" && req.method !== "HEAD") || !String(req.headers.accept ?? "").includes("text/html")) return false;
    const at = linkOf(path);
    if (!at) return false;
    let s: Shared | null = null;
    try {
      this.o.often(req, "read");
      s = await this.find(...at);
    } catch {
      // The page itself has to open, whatever the lists say.
    }
    if (!s) return false;
    this.html(req, res, withTags(readFileSync(join(dist, "index.html"), "utf8"), this.tags(s), this.site(req)));
    return true;
  }
  private html(req: IncomingMessage, res: ServerResponse, html: string) {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" });
    res.end(req.method === "HEAD" ? undefined : html);
  }
}
