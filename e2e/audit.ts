/**
 * What a screenshot can't show, measured on the page: text under 4.5:1 (3:1 when large), text under 13 px,
 * touch targets under 44 px, anything that runs past the right edge (a clipped page reports no overflow), words cut off by
 * their box, and words that run out of it. Text over artwork is skipped, because its background isn't one colour.
 * Runs in the page, so it is a string: no build step sits between this and the browser.
 */
export const AUDIT = `(() => {
  const parse = (c) => { const m = c.match(/[\\d.]+/g); return m ? m.map(Number) : [0, 0, 0, 0]; };
  const cv = document.createElement("canvas"); cv.width = cv.height = 1;
  const g = cv.getContext("2d", { willReadFrequently: true });
  const rgba = (c) => { g.clearRect(0, 0, 1, 1); g.fillStyle = "#000"; g.fillStyle = c; g.fillRect(0, 0, 1, 1); const d = g.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const over = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const lum = (c) => { const f = c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const seen = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && !e.closest("[aria-hidden=true], .sr-only"); };
  const label = (e) => (e.innerText || e.getAttribute("aria-label") || e.className || e.tagName).toString().trim().replace(/\\s+/g, " ").slice(0, 40);
  const low = new Map(), tiny = new Map(), small = new Map();
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const t = walk.currentNode; const e = t.parentElement;
    if (!t.data.trim() || !e || !seen(e) || e.closest("svg, script, style, [disabled]")) continue;
    const s = getComputedStyle(e); const px = parseFloat(s.fontSize);
    if (px < 13) tiny.set(label(e), px);
    const layers = []; let art = false, alpha = 1;
    // A selected tab's fill is a sibling that slides behind the label.
    const pill = e.querySelector(":scope > .m-pill");
    if (pill) layers.push(rgba(getComputedStyle(pill).backgroundColor));
    for (let n = pill ? null : e; n; n = n.parentElement) {
      const cs = getComputedStyle(n);
      alpha *= Number(cs.opacity);
      if (cs.backgroundImage !== "none") art = true;
      if ([...n.children].some((k) => k !== e && !k.contains(e) && (k.tagName === "IMG" || k.querySelector(":scope > img")) && getComputedStyle(k).position === "absolute")) art = true;
      const b = rgba(cs.backgroundColor);
      if (b[3] > 0) layers.push(b);
      if (b[3] > 0.98) break;
    }
    // Not on the screen at all until the mouse is over it.
    if (art || !alpha) continue;
    const bg = layers.reverse().reduce((a, b) => over(b, a), [0, 0, 0, 1]);
    const c = rgba(s.color); c[3] *= alpha;
    const r = ratio(over(c, bg), bg); const big = px >= 24 || (px >= 18.6 && Number(s.fontWeight) >= 700);
    if (r < (big ? 3 : 4.5)) low.set(label(e), r.toFixed(2));
  }
  if (innerWidth < 600) for (const e of document.querySelectorAll("a, button, input, select, textarea, [role=button], [role=tab], [role=radio]")) {
    if (!seen(e) || e.disabled) continue;
    const r = e.getBoundingClientRect(); const a = getComputedStyle(e, "::after");
    const h = a.content !== "none" && a.position === "absolute" ? Math.max(r.height, parseFloat(a.height) || 0) : r.height;
    if (h < 43.5) small.set(label(e), Math.round(r.width) + "x" + Math.round(h));
  }
  const wide = new Map();
  const cut = (e) => { for (let n = e.parentElement; n && n !== document.body; n = n.parentElement) { if (getComputedStyle(n).overflowX !== "visible") return true; } return false; };
  for (const e of document.querySelectorAll("main *, .page *")) {
    const r = e.getBoundingClientRect();
    if (r.right > innerWidth + 1 && r.width > 0 && r.left < innerWidth && !cut(e)) wide.set(label(e), Math.round(r.right - innerWidth) + "px");
  }
  // Words are measured line by line, against every box that clips them and the first one with a visible edge.
  const cropped = new Map(), spill = new Map();
  const words = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); const range = document.createRange();
  while (words.nextNode()) {
    const t = words.currentNode; const e = t.parentElement;
    if (!t.data.trim() || !e || !seen(e) || e.closest("svg, script, style, option")) continue;
    range.selectNodeContents(t);
    const lines = [...range.getClientRects()].filter((r) => r.width > 0);
    if (!lines.length) continue;
    const left = Math.min(...lines.map((r) => r.left)), right = Math.max(...lines.map((r) => r.right)), top = Math.min(...lines.map((r) => r.top)), bottom = Math.max(...lines.map((r) => r.bottom));
    let edge = false;
    for (let n = e; n && n !== document.body; n = n.parentElement) {
      const cs = getComputedStyle(n); const b = n.getBoundingClientRect();
      if (cs.overflowX === "auto" || cs.overflowX === "scroll" || cs.position === "fixed") break;
      const past = Math.round(Math.max(b.left - left, right - b.right));
      if (cs.overflowX !== "visible" && cs.display !== "inline") {
        const down = Math.round(Math.max(b.top - top, bottom - b.bottom));
        if (past > 1 || down > 5) { cropped.set(label(e), Math.max(past, down) + "px"); break; }
      } else if (!edge && cs.display !== "inline" && (rgba(cs.backgroundColor)[3] > 0.02 || parseFloat(cs.borderLeftWidth) > 0 || n.tagName === "BUTTON")) {
        edge = true;
        if (past > 1) spill.set(label(e), past + "px");
      }
    }
  }
  return { wide: [...wide], cut: [...cropped], spill: [...spill], low: [...low], tiny: [...tiny], small: [...small] };
})()`;
