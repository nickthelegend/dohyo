/** Names for scripted players. The captains of earlier runs keep theirs on testnet, so Kai may have to be Kai2 this time. */
import { SocialClient, memorySessions } from "../packages/sdk/dist/index.js";

export async function freeName(web: string, name: string): Promise<string> {
  const app = new SocialClient({ server: process.env.AGON_SERVER ?? `${web}/api`, sessions: memorySessions() });
  for (let n = 1; ; n++) {
    const to = n === 1 ? name : `${name}${n}`;
    const why = await app.whyNot(to);
    if (!why) return to;
    if (n > 50) throw new Error(why);
  }
}
