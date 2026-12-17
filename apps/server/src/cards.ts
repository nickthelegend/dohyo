/** Share cards: an SVG fight card rendered from the clash as stored on chain. */
import { Agon, scorePct, statusOf, stroopsToXlm, formatUsd } from "@agon/sdk";

const agon = new Agon();
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

export async function clashCard(id: bigint, names: Record<string, string>): Promise<string> {
  const c = await agon.clash.get(id);
  const st = statusOf(c.status);
  const nameA = names[c.creator] || short(c.creator);
  const nameB = c.joiner ? names[c.joiner] || short(c.joiner) : "open seat";
  const done = st === "Settled" || st === "Refunded";
  const aWon = c.winner === c.creator;
  const bWon = !!c.winner && c.winner === c.joiner;
  const head = st === "Settled" ? "KO" : st === "Refunded" ? (c.stale ? "VOID" : "DRAW") : st.toUpperCase();
  const corner = (x: number, label: string, side: { market: { symbol: string }; up: boolean }, score: bigint, s0: bigint, s1: bigint, won: boolean, color: string) => `
  <g transform="translate(${x},150)">
    <text font-size="22" fill="#9aa3ad" font-family="Inter, Arial" letter-spacing="3">${esc(label.toUpperCase())}</text>
    <text y="70" font-size="64" font-weight="800" fill="${won ? color : "#f2f4f6"}" font-family="Inter, Arial">${esc(side.market.symbol)} ${side.up ? "▲" : "▼"}</text>
    ${done && !c.stale ? `<text y="120" font-size="32" fill="${color}" font-family="JetBrains Mono, monospace">${esc(scorePct(score))}</text>
    <text y="160" font-size="20" fill="#9aa3ad" font-family="JetBrains Mono, monospace">${esc(formatUsd(s0))} → ${esc(formatUsd(s1))}</text>` : ""}
    ${won ? `<text y="210" font-size="26" font-weight="800" fill="${color}" font-family="Inter, Arial" letter-spacing="4">WINNER</text>` : ""}
  </g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#07080a"/>
  <rect x="0" y="0" width="600" height="630" fill="#c8ff2e" opacity="0.05"/>
  <rect x="600" y="0" width="600" height="630" fill="#ff3b4a" opacity="0.05"/>
  <rect x="0" y="0" width="1200" height="6" fill="#c8ff2e"/>
  <rect x="600" y="0" width="600" height="6" fill="#ff3b4a"/>
  <text x="60" y="80" font-size="30" font-weight="900" fill="#f2f4f6" font-family="Inter, Arial" letter-spacing="8">AGON</text>
  <text x="1140" y="80" text-anchor="end" font-size="24" fill="#9aa3ad" font-family="JetBrains Mono, monospace">CLASH #${c.id} · ${c.rounds * 5} MIN · ${esc(stroopsToXlm(c.stake))} XLM</text>
  ${corner(60, nameA, c.a, c.a_score, c.a_start, c.a_end, aWon, "#c8ff2e")}
  ${corner(660, nameB, c.b, c.b_score, c.b_start, c.b_end, bWon, "#ff3b4a")}
  <text x="600" y="330" text-anchor="middle" font-size="44" font-weight="900" fill="#f2f4f6" font-family="Inter, Arial">${esc(head)}</text>
  <text x="60" y="590" font-size="20" fill="#9aa3ad" font-family="Inter, Arial">Settled on Stellar testnet by Reflector boundary prices</text>
</svg>`;
}
