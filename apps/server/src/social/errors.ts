import type { SocialErrorCode } from "@dohyo/sdk";

const STATUS: Record<SocialErrorCode, number> = {
  SIGN_IN: 401, TOKEN_EXPIRED: 401, KEY_EXPIRED: 401, BAD_SIGNATURE: 401, REPLAYED: 409, CLOCK: 400, NOT_ALLOWED: 403, BLOCKED: 403, NOT_FOUND: 404,
  BAD_INPUT: 400, NOT_ON_CHAIN: 422, SLOW_DOWN: 429, SETUP_REQUIRED: 503, CHAIN_DOWN: 503, STARTING: 503, OFFLINE: 503, INTERNAL: 500,
};

/** A refusal the app can show as it is. */
export class Refused extends Error {
  readonly status: number;
  constructor(
    readonly code: SocialErrorCode,
    message: string,
    readonly more: { retryAfter?: number; result?: unknown } = {},
  ) {
    super(message);
    this.status = STATUS[code];
  }
}
export const refuse = (code: SocialErrorCode, message: string, more?: { retryAfter?: number; result?: unknown }): never => {
  throw new Refused(code, message, more);
};
