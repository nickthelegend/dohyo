import type { Page } from "@playwright/test";

/**
 * Polls the page with evaluate() until `text` shows. Headless Chrome otherwise
 * left a hidden page's large RPC responses unread (Dec 17 probe), so the
 * active poll keeps the renderer busy the way a person looking at it would.
 */
export async function waitText(page: Page, text: string | RegExp, timeoutMs = 180_000, root = "body"): Promise<string> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const body = String(await page.evaluate(`document.querySelector(${JSON.stringify(root)})?.innerText ?? ""`));
    if (typeof text === "string" ? body.toLowerCase().includes(text.toLowerCase()) : text.test(body)) return body;
    if (Date.now() > end) throw new Error(`timed out waiting for ${text}; page shows:\n${body.slice(0, 1500)}`);
    await page.waitForTimeout(1500);
  }
}
