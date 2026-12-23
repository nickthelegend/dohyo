/**
 * Import this first in a test that asks the ring itself where the fighters stand. Only the development page tells that
 * (`window.__bout`); on the built app such a test would wait for nothing.
 */
import "../packages/sdk/src/old-names.ts";

const web = process.env.DOHYO_WEB ?? "http://localhost:5190";
const page = await fetch(web).then((r) => r.text()).catch(() => "");
if (!page.includes("/@vite/client")) {
  console.error(`${page ? `${web} is the built app` : `Nothing answers at ${web}`}. This test needs the development page: \`pnpm run server\` and \`pnpm dev\` in two terminals.`);
  process.exit(1);
}
