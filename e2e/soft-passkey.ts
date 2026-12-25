/**
 * A passkey for a browser that has no test authenticator of its own, like Playwright's WebKit. Its keys are real P-256
 * keys, and testnet checks what they sign. What it leaves out is the browser's own part: the window that asks, and where
 * Safari keeps the key. So a run with it says nothing about those.
 */
import { createHash, createPrivateKey, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import type { Page } from "@playwright/test";
import { keepAccount } from "../scripts/accounts.ts";
import { passkeyAddress } from "../scripts/lib.ts";

const sha = (x: Buffer) => createHash("sha256").update(x).digest();
const b64 = (x: Buffer) => x.toString("base64url");
const head = (type: number, n: number) => (n < 24 ? Buffer.from([type | n]) : n < 256 ? Buffer.from([type | 24, n]) : Buffer.from([type | 25, n >> 8, n & 255]));
const text = (s: string) => Buffer.concat([head(0x60, s.length), Buffer.from(s)]);

interface Asked {
  kind: "create" | "get";
  rpId?: string;
  challenge: string;
  allow: string[];
  user?: string;
  origin: string;
}

/** Counts what it signed. A new key is kept and its address listed before the page hears of it. */
export async function softPasskey(page: Page, by = "pnpm demo") {
  const keys = new Map<string, { pem: string; rpId: string; user: string }>();
  let signed = 0;
  await page.exposeFunction("softPasskey", (a: Asked) => {
    const host = new URL(a.origin).hostname;
    const rpId = a.rpId ?? host;
    if (rpId !== host && !host.endsWith(`.${rpId}`)) throw new Error(`a passkey for ${rpId} can't be used at ${host}`);
    const client = Buffer.from(JSON.stringify({ type: `webauthn.${a.kind}`, challenge: a.challenge, origin: a.origin, crossOrigin: false }));
    if (a.kind === "create") {
      const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
      const { x, y } = publicKey.export({ format: "jwk" });
      const id = randomBytes(32);
      const cose = Buffer.concat([Buffer.from("a5010203262001215820", "hex"), Buffer.from(x!, "base64url"), Buffer.from("225820", "hex"), Buffer.from(y!, "base64url")]);
      const data = Buffer.concat([sha(Buffer.from(rpId)), Buffer.from([0x45, 0, 0, 0, 0]), Buffer.alloc(16), Buffer.from([0, id.length]), id, cose]);
      const attestation = Buffer.concat([head(0xa0, 3), text("fmt"), text("none"), text("attStmt"), head(0xa0, 0), text("authData"), head(0x40, data.length), data]);
      const key = { pem: privateKey.export({ type: "pkcs8", format: "pem" }) as string, rpId, user: a.user ?? "" };
      keepAccount(passkeyAddress(id), { passkey: { id: b64(id), ...key } }, by);
      keys.set(b64(id), key);
      return { id: b64(id), client: b64(client), data: b64(data), attestation: b64(attestation), publicKey: b64(publicKey.export({ type: "spki", format: "der" })) };
    }
    const found = [...keys].find(([id, k]) => k.rpId === rpId && (!a.allow.length || a.allow.includes(id)));
    if (!found) throw new Error("no passkey for this page here");
    const data = Buffer.concat([sha(Buffer.from(rpId)), Buffer.from([0x05, 0, 0, 0, ++signed])]);
    return { id: found[0], client: b64(client), data: b64(data), signature: b64(sign("sha256", Buffer.concat([data, sha(client)]), createPrivateKey(found[1].pem))), user: found[1].user };
  });
  await page.addInitScript(`(() => {
    const to = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)).buffer;
    const from = (b) => btoa(String.fromCharCode(...new Uint8Array(b.buffer ? b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) : b))).replace(/\\+/g, "-").replace(/\\//g, "_").replace(/=+$/, "");
    class PublicKeyCredential {
      static async isConditionalMediationAvailable() { return false; }
      static async isUserVerifyingPlatformAuthenticatorAvailable() { return true; }
    }
    const made = (r, response) => Object.assign(new PublicKeyCredential(), { id: r.id, rawId: to(r.id), type: "public-key", authenticatorAttachment: "platform", response, getClientExtensionResults: () => ({}) });
    const ask = (kind, o, rpId) => window.softPasskey({ kind, rpId, challenge: from(o.challenge), allow: (o.allowCredentials ?? []).map((c) => from(c.id)), user: o.user && from(o.user.id), origin: location.origin })
      .catch((e) => { throw new DOMException(e.message, "NotAllowedError"); });
    const credentials = {
      async create({ publicKey: o }) {
        const r = await ask("create", o, o.rp.id);
        return made(r, { clientDataJSON: to(r.client), attestationObject: to(r.attestation), getTransports: () => ["internal"], getPublicKeyAlgorithm: () => -7, getPublicKey: () => to(r.publicKey), getAuthenticatorData: () => to(r.data) });
      },
      async get({ publicKey: o }) {
        const r = await ask("get", o, o.rpId);
        return made(r, { clientDataJSON: to(r.client), authenticatorData: to(r.data), signature: to(r.signature), userHandle: r.user ? to(r.user) : null });
      },
    };
    Object.defineProperty(navigator, "credentials", { value: credentials, configurable: true });
    window.PublicKeyCredential = PublicKeyCredential;
  })();`);
  return { approvals: () => signed };
}
