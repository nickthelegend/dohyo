/**
 * Settings were called AGON_… until Dec 23 2026. An old name still counts where the new one isn't set. Imported first by
 * everything that reads one, and asked again after an .env has been read. Take this file out, and its imports, when
 * nobody has an old .env any more.
 */
export function oldNames() {
  if (typeof process === "undefined" || !process.env) return;
  for (const [name, value] of Object.entries(process.env)) {
    const now = name.replace(/^(VITE_)?AGON_/, "$1DOHYO_");
    if (now !== name && value !== undefined) process.env[now] ??= value;
  }
}
oldNames();
