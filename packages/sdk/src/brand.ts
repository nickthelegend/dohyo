/**
 * The product's name, in one place: the app, page titles, share cards, passkeys, the coach and the start script read
 * it from here. After a change, `npx tsx scripts/name-docs.ts <old name>` puts the new one in the docs. The game was
 * called Agon until Dec 22 2026. That name stays in the contracts and the tags they check a signature against, in the
 * keys under which a browser has saved things, and in data files: changing it there would break what people signed or saved.
 */
export const PRODUCT = "Dohyo";
