/**
 * A CDP virtual WebAuthn authenticator per browser context. This is Chrome's
 * own test authenticator (real P-256 keys, real WebAuthn ceremony, real
 * signatures verified on chain); it stands in for a phone or laptop passkey.
 */
import type { BrowserContext, Page } from "@playwright/test";
import { keepAccount } from "../scripts/accounts.ts";
import { passkeyAddress } from "../scripts/lib.ts";

/** `by`: who makes the accounts, for the list of our own. A passkey is kept and its address listed before its account is on testnet; if that fails, the script ends. */
export async function virtualAuthenticator(page: Page, by = "pnpm demo") {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
  cdp.on("WebAuthn.credentialAdded", ({ credential }) => void keepAccount(passkeyAddress(Buffer.from(credential.credentialId, "base64")), { passkey: credential }, by));
  return { cdp, authenticatorId };
}

export type Ctx = BrowserContext;
