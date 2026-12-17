import { chromium } from "@playwright/test";
const out = process.argv[2];
const routes = process.argv.slice(3);
const b = await chromium.launch({ channel: "chrome" });
for (const [w, h, tag] of [[1440, 900, "d"], [375, 812, "m"]] as const) {
  const p = await b.newPage({ viewport: { width: w, height: h } });
  for (const r of routes) {
    await p.goto(`http://localhost:5190${r}`);
    for (let i = 0; i < 6; i++) { await p.waitForTimeout(1500); await p.evaluate("1"); }
    const over = await p.evaluate("document.documentElement.scrollWidth - innerWidth");
    const name = `${tag}${r.replace(/\//g, "_") || "_home"}.png`;
    await p.screenshot({ path: `${out}/${name}`, fullPage: false });
    console.log(name, "overflow", over);
  }
  await p.close();
}
await b.close();
