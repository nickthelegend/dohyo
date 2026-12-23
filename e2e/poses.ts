/**
 * Every moment of a bout for every pairing asked for, as one contact sheet per size: for looking at, and it measures that
 * the hands of each pair meet. It drives the engine by hand on the practice page of a dev server; no price is involved.
 *
 *   npx tsx e2e/poses.ts <out-dir> [--size=phone | --size=desk] [--pairs=mimi:goro,hana:iwao] [--only=waiting,edge]
 */
import "./dev-page.ts";
import { chromium } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { shut } from "./shut.ts";

const WEB = process.env.DOHYO_WEB ?? "http://localhost:5190";
const out = process.argv[2];
if (!out || out.startsWith("--")) throw new Error("usage: tsx e2e/poses.ts <out-dir>");
mkdirSync(out, { recursive: true });
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1];
const SIZES = [
  { name: "phone", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  { name: "desk", viewport: { width: 1440, height: 900 } },
].filter((s) => !arg("size") || arg("size") === s.name);
const PAIRS = (arg("pairs") ?? "hana:iwao,mimi:goro").split(",").map((p) => p.split(":"));
/** What to do, then how long to wait before the picture. */
const MOMENTS: [string, string, number][] = [
  ["empty corner", "b.cast(A, null); b.to('rest', { cut: true })", 500],
  ["rival leaps in", "b.cast(A, null); b.to('rest', { cut: true }); b.cast(A, B)", 330],
  ["waiting", "b.to('rest', { cut: true })", 700],
  ["stamp", "b.to('rest', { cut: true }); b.to('ready')", 620],
  ["salt", "", 1_950],
  ["line", "", 1_300],
  ["crash", "b.score(0, 0); b.to('live')", 420],
  ["level", "b.score(0.02, 0); b.to('live', { cut: true })", 900],
  ["edge left", "b.score(-0.97, 0); b.to('live', { cut: true })", 1_300],
  ["edge right", "b.score(0.97, 0); b.to('live', { cut: true })", 1_300],
  ["last seconds", "b.score(0.35, 0.95); b.to('live', { cut: true })", 1_600],
  ["thrown right", "b.score(0.6, 0); b.to('live', { cut: true }); b.end('a')", 800],
  ["landed right", "", 1_500],
  ["winner left corner", "", 2_300],
  ["thrown left", "b.score(-0.6, 0); b.to('live', { cut: true }); b.end('b')", 800],
  ["landed left", "", 1_500],
  ["winner right corner", "", 2_300],
  ["opened afterwards", "b.end('b', true); b.to('rest', { cut: true }); b.end('a', true)", 500],
  ["draw", "b.score(0.3, 0); b.to('live', { cut: true }); b.to('even')", 1_600],
];
let bad = 0;
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--mute-audio"] });
try {
  for (const { name, ...how } of SIZES) {
    const page = await (await browser.newContext(how)).newPage();
    page.on("pageerror", (e) => (bad++, console.log("BAD page error", e.message)));
    await page.goto(`${WEB}/practice/bout`);
    await page.waitForSelector(".ring.on");
    // Only the ring, as big as it is on the page, with nothing over it.
    await page.addStyleTag({ content: ".ring-hud, .ring-sound, .practice-bout > .bar, .practice-bout .combo { visibility: hidden !important }" });
    for (const [a, b] of PAIRS) {
      const cells: { what: string; jpg: string }[] = [];
      for (const [what, does, ms] of MOMENTS) {
        const wanted = !arg("only") || arg("only")!.split(",").some((w) => what.includes(w));
        if (does && (wanted || MOMENTS[MOMENTS.findIndex((m) => m[0] === what) + 1]?.[1] === ""))
          await page.evaluate(`(async () => {
            const { firstLook, lastLook } = await import("/src/bout/cut.ts"); const { wrestler } = await import("/src/fighters.ts");
            const whole = async (n, belt) => { const w = wrestler(n, belt); return { ...(await firstLook(w)), ...(await lastLook(w)) }; };
            const [A, B] = await Promise.all([whole("${a}", ""), whole("${b}", "-white")]);
            const b = window.__bout; b.cast(A, B); ${does};
          })()`);
        else if (!wanted && does) continue;
        await page.waitForTimeout(ms);
        const s = (await page.evaluate("window.__bout.see()")) as { gap: number; phase: string };
        if (["level", "edge left", "edge right", "last seconds"].includes(what) && Math.abs(s.gap) > 26) (bad++, console.log(`BAD ${a} against ${b}, ${what}, ${name}: hands ${s.gap.toFixed(0)} units apart`));
        if (wanted) cells.push({ what: `${what}`, jpg: (await page.locator(".ring").screenshot({ type: "jpeg", quality: 86 })).toString("base64") });
      }
      const sheet = await browser.newPage({ viewport: { width: name === "phone" ? 1960 : 2880, height: 600 } });
      const cols = name === "phone" ? 5 : 3;
      await sheet.setContent(`<style>body{margin:0;background:#333;color:#fff;font:600 22px sans-serif}div{display:grid;grid-template-columns:repeat(${cols},1fr);gap:4px}figure{margin:0;position:relative}img{width:100%;display:block}figcaption{position:absolute;left:8px;top:4px;text-shadow:0 0 4px #000}</style><div>${cells.map((c) => `<figure><img src="data:image/jpeg;base64,${c.jpg}"><figcaption>${c.what}</figcaption></figure>`).join("")}</div>`);
      writeFileSync(`${out}/${name}-${a}-${b}.jpg`, await sheet.screenshot({ fullPage: true, type: "jpeg", quality: 84 }));
      await sheet.close();
      console.log(`${out}/${name}-${a}-${b}.jpg`);
    }
  }
} finally {
  await shut(browser);
}
process.exit(bad ? 1 : 0);
