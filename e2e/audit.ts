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

/**
 * What lies on what, on the screen as it is right now. `lap`: words on other words, and a button on another button. `hid`: words with
 * something else painted over them. `tight`: two words of different parts that stand against each other without a gap, as when a row has
 * lost its styles ("Both stakes locked1.00 XLM"). `bent`: pictures that are not as wide as they should be for their height. A bar, a sheet or a toast
 * may cover what scrolls beneath it, as long as nothing shines through. Run it in every state, not only on a page's first screen.
 */
export const LAPS = `(() => {
  const paints = (e) => { const s = getComputedStyle(e); return s.backgroundImage !== "none" || /^rgb\\(/.test(s.backgroundColor) || parseFloat(s.backgroundColor.split(/[,/]/)[3] ?? "1") > 0.9 || ["IMG", "CANVAS", "VIDEO"].includes(e.tagName); };
  const layer = (e) => { for (let n = e; n && n !== document.body; n = n.parentElement) if (/fixed|sticky/.test(getComputedStyle(n).position) || n.matches("[role=dialog], dialog, .toast")) return n; return document.body; };
  // What is left of a box after everything around it that scrolls or cuts off, or nothing.
  const seen = (e, q, air) => {
    let r = { l: q.left, r: q.right, t: q.top + q.height * air, b: q.bottom - q.height * air };
    for (let n = e; n && n !== document.body; n = n.parentElement) {
      const s = getComputedStyle(n); if (s.overflowX === "visible" && s.overflowY === "visible") { if (s.position === "fixed") break; continue; }
      const b = n.getBoundingClientRect(); r = { l: Math.max(r.l, b.left), r: Math.min(r.r, b.right), t: Math.max(r.t, b.top), b: Math.min(r.b, b.bottom) };
    }
    r = { l: Math.max(r.l, 0), r: Math.min(r.r, innerWidth), t: Math.max(r.t, 0), b: Math.min(r.b, innerHeight) };
    return r.r - r.l > 2 && r.b - r.t > 2 ? r : null;
  };
  const shown = (e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const pointers = document.createElement("style"); pointers.textContent = "* { pointer-events: auto !important; }"; document.head.append(pointers);
  const items = []; const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); const range = document.createRange();
  while (walk.nextNode()) {
    const t = walk.currentNode, e = t.parentElement;
    if (!t.data.trim() || !e || e.closest("script, style, option, .sr-only") || !shown(e)) continue;
    range.selectNodeContents(t);
    for (const q of range.getClientRects()) {
      // The ink is lower than the line: a fifth above and below is air.
      const r = seen(e, q, 0.2);
      if (r) items.push({ e, r, t, in: layer(e), says: t.data.trim().replace(/\\s+/g, " ").slice(0, 28) });
    }
  }
  const at = (r, x, y) => document.elementsFromPoint(r.l + (r.r - r.l) * x, r.t + (r.b - r.t) * y);
  const lap = new Set(), hid = new Set();
  // What lies over a word at three points of it, from the top down to the word itself.
  for (const i of items) {
    const over = [0.15, 0.5, 0.85].map((x) => { const all = at(i.r, x, 0.5); const me = all.findIndex((e) => e === i.e || i.e.contains(e)); return all.slice(0, me < 0 ? all.length : me).find((e) => paints(e) && !e.contains(i.e)); });
    i.gone = over.every(Boolean);
    const by = over.find((e) => e && layer(e) === i.in);
    if (by) hid.add('"' + i.says + '" under ' + by.tagName.toLowerCase() + "." + (by.getAttribute("class") ?? "").split(" ")[0]);
  }
  for (let a = 0; a < items.length; a++) for (let b = a + 1; b < items.length; b++) {
    const [p, q] = [items[a], items[b]];
    if (p.gone || q.gone || p.e === q.e) continue;
    const w = Math.min(p.r.r, q.r.r) - Math.max(p.r.l, q.r.l), h = Math.min(p.r.b, q.r.b) - Math.max(p.r.t, q.r.t);
    if (w < 2 || h < 2) continue;
    if (p.in !== q.in) {
      const x = (Math.max(p.r.l, q.r.l) + Math.min(p.r.r, q.r.r)) / 2, y = (Math.max(p.r.t, q.r.t) + Math.min(p.r.b, q.r.b)) / 2;
      const all = document.elementsFromPoint(x, y); const [i, j] = [p.e, q.e].map((e) => all.findIndex((n) => n === e || e.contains(n)));
      if (i < 0 || j < 0 || all.slice(Math.min(i, j), Math.max(i, j)).some(paints)) continue;
    }
    lap.add('"' + p.says + '" on "' + q.says + '" ' + Math.round(w) + "x" + Math.round(h));
  }
  // Neighbours on one line, a letter or number against a letter, a number or an amount, less than 4 px apart. A space somebody wrote is enough, and in small letters that is 3 px.
  const tight = new Set();
  const spaced = (a, b) => { const r = document.createRange(); r.setStartAfter(a); r.setEndBefore(b); return /^\\s/.test(r.toString() + b.data) || /\\s$/.test(a.data); };
  for (const p of items) for (const q of items) {
    if (p.e === q.e || p.in !== q.in || p.gone || q.gone) continue;
    const gap = q.r.l - p.r.r, h = Math.min(p.r.b, q.r.b) - Math.max(p.r.t, q.r.t);
    if (gap < -1 || gap >= 4 || h < 4 || (gap > 2.5 && spaced(p.t, q.t)) || !/[\\p{L}\\p{N}]$/u.test(p.t.data) || !/^[\\p{L}\\p{N}\\p{Sc}+−]/u.test(q.t.data)) continue;
    tight.add('"' + p.says + '" against "' + q.says + '" ' + gap.toFixed(1) + " px");
  }
  // Two buttons on each other. A star on its own sticker, and a link that is stretched over its card, are meant so: they share a parent.
  const name = (e) => '"' + (e.getAttribute("aria-label") ?? e.textContent ?? "").trim().replace(/\\s+/g, " ").slice(0, 28) + '"';
  const buttons = [...document.querySelectorAll("button, a[href], input, textarea, select")].filter(shown).map((e) => ({ e, r: seen(e, e.getBoundingClientRect(), 0), in: layer(e) })).filter((b) => b.r);
  for (let a = 0; a < buttons.length; a++) for (let b = a + 1; b < buttons.length; b++) {
    const [p, q] = [buttons[a], buttons[b]];
    if (p.in !== q.in || p.e.contains(q.e) || q.e.contains(p.e) || p.e.parentElement === q.e.parentElement || p.e.parentElement.contains(q.e) && p.e.parentElement.matches("article, li, .post") || q.e.parentElement.contains(p.e) && q.e.parentElement.matches("article, li, .post")) continue;
    const w = Math.min(p.r.r, q.r.r) - Math.max(p.r.l, q.r.l), h = Math.min(p.r.b, q.r.b) - Math.max(p.r.t, q.r.t);
    if (w > 6 && h > 6) lap.add("button " + name(p.e) + " on " + name(q.e) + " " + Math.round(w) + "x" + Math.round(h));
  }
  const bent = new Set();
  for (const i of document.images) {
    if (!i.naturalWidth || !shown(i) || getComputedStyle(i).objectFit !== "fill") continue;
    const [w, h] = [i.offsetWidth, i.offsetHeight]; if (w < 8 || h < 8) continue;
    if (Math.abs((w / h) / (i.naturalWidth / i.naturalHeight) - 1) > 0.04) bent.add((i.getAttribute("src") ?? "").split("/").pop().slice(0, 32) + " " + w + "x" + h);
  }
  pointers.remove();
  return { lap: [...lap], hid: [...hid], tight: [...tight], bent: [...bent] };
})()`;
