/** Names for scripted players. The captains of earlier runs keep theirs on testnet, so Kai may have to be "Kai 2" this time. */
import "../packages/sdk/src/old-names.ts";
import { SocialClient, memorySessions } from "../packages/sdk/dist/index.js";

export async function freeName(web: string, name: string): Promise<string> {
  const no = await new SocialClient({ server: process.env.DOHYO_SERVER ?? `${web}/api`, sessions: memorySessions() }).whyNot(name);
  if (no && !no.free) throw new Error(no.why);
  return no?.free ?? name;
}
