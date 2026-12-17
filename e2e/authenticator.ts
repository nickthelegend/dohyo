/**
 * A CDP virtual WebAuthn authenticator per browser context. This is Chrome's
 * own test authenticator (real P-256 keys, real WebAuthn ceremony, real
 * signatures verified on chain); it stands in for a phone or laptop passkey.
 */
import type { BrowserContext, Page } from "@playwright/test";

export async function virtualAuthenticator(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
  return { cdp, authenticatorId };
}

export type Ctx = BrowserContext;
