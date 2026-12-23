import { Buffer } from "buffer";

// The Stellar SDK, smart-account-kit and @dohyo/sdk use Buffer; browsers do not ship it.
(globalThis as any).Buffer ??= Buffer;
