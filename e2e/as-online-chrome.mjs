/** For e2e/as-online.ts: every Chrome that a test starts gets its switches. */
import { chromium } from "@playwright/test";

const more = JSON.parse(process.env.DOHYO_CHROME_ARGS ?? "[]");
const launch = chromium.launch.bind(chromium);
chromium.launch = (o = {}) => launch({ ...o, args: [...(o.args ?? []), ...more] });
