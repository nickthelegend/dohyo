/**
 * Share cards: an SVG fight card rendered from the clash as stored on chain, in the app's palette
 * (near-black, electric cyan corner A, marble corner B, laurel gold for the winner). Scores are green when positive and red when negative.
 */
import { Agon, PRODUCT, scorePct, statusOf, stroopsToXlm, formatUsd } from "@dohyo/sdk";

const agon = new Agon();
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

export async function clashCard(id: bigint, nameOf: (address: string) => string): Promise<string> {
  const c = await agon.clash.get(id);
  const st = statusOf(c.status);
  const nameA = nameOf(c.creator) || short(c.creator);
  const nameB = c.joiner ? nameOf(c.joiner) || short(c.joiner) : "open seat";
  const done = st === "Settled" || st === "Refunded";
  const aWon = c.winner === c.creator;
  const bWon = !!c.winner && c.winner === c.joiner;
  const head = st === "Settled" ? "KO" : st === "Refunded" ? (c.stale ? "VOID" : "DRAW") : st.toUpperCase();
  const corner = (x: number, label: string, side: { market: { symbol: string }; up: boolean }, score: bigint, s0: bigint, s1: bigint, won: boolean, color: string) => `
  <g transform="translate(${x},150)">
    <text font-size="22" fill="#9db0b5" font-family="Inter, Arial" letter-spacing="3">${esc(label.toUpperCase())}</text>
    <text y="70" font-size="64" font-weight="800" fill="${won ? color : "#eef9fa"}" font-family="Inter, Arial">${esc(side.market.symbol)} ${side.up ? "▲" : "▼"}</text>
    ${done && !c.stale ? `<text y="120" font-size="32" fill="${score > 0n ? "#30d158" : score < 0n ? "#ff453a" : "#eef9fa"}" font-family="JetBrains Mono, monospace">${esc(scorePct(score))}</text>
    <text y="160" font-size="20" fill="#9db0b5" font-family="JetBrains Mono, monospace">${esc(formatUsd(s0, 1))} → ${esc(formatUsd(s1, 1))}</text>` : ""}
    ${won ? `<text y="210" font-size="26" font-weight="800" fill="#d4af37" font-family="Inter, Arial" letter-spacing="4">WINNER</text>` : ""}
  </g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#000507"/>
  <rect x="0" y="0" width="600" height="630" fill="#19e6f5" opacity="0.08"/>
  <rect x="600" y="0" width="600" height="630" fill="#e4dcc6" opacity="0.08"/>
  <rect x="0" y="0" width="1200" height="6" fill="#19e6f5"/>
  <rect x="600" y="0" width="600" height="6" fill="#e4dcc6"/>
  <text x="60" y="80" font-size="30" font-weight="800" font-style="italic" fill="#eef9fa" font-family="Inter, Arial" letter-spacing="-1">${esc(PRODUCT.toLowerCase())}</text>
  <text x="1140" y="80" text-anchor="end" font-size="24" fill="#9db0b5" font-family="JetBrains Mono, monospace">FIGHT #${c.id} · ${c.rounds * 5} MIN · ${esc(stroopsToXlm(c.stake))} XLM EACH</text>
  ${corner(60, nameA, c.a, c.a_score, c.a_start, c.a_end, aWon, "#19e6f5")}
  ${corner(660, nameB, c.b, c.b_score, c.b_start, c.b_end, bWon, "#e4dcc6")}
  <text x="600" y="330" text-anchor="middle" font-size="44" font-weight="900" fill="#eef9fa" font-family="Inter, Arial">${esc(head)}</text>
  <text x="60" y="590" font-size="20" fill="#9db0b5" font-family="Inter, Arial">Settled on Stellar testnet by Reflector boundary prices</text>
</svg>`;
}
