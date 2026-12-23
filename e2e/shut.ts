import type { Browser } from "@playwright/test";

/**
 * Closes Chrome and waits ten seconds for it at most. Playwright waits without a limit until every process that Chrome
 * started has let go of its output. Now and then one keeps it, the crash reporter for example, although Chrome itself is
 * gone, and the test never ended. Then this ends it a moment later, with the exit code it has by then.
 */
export async function shut(browser: Browser): Promise<void> {
  const gone = browser.close().then(() => true, () => true);
  if (await Promise.race([gone, new Promise<boolean>((r) => setTimeout(() => r(false), 10_000))])) return;
  console.log("Chrome is closed, but one of its helpers still holds its output. Not waiting for it.");
  setTimeout(() => process.exit(), 5_000).unref();
}
