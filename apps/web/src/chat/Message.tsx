/** One message. Its body is a bubble, a big emoji, a sticker or a card, and everything you can do to it is one tap away. */
import { ART } from "../art";
import { memo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { PRODUCT, QUICK_REACTIONS, type SquadRole } from "@dohyo/sdk";
import { social, type Shown } from "../lib/social";
import { KindTag, TxLink } from "../components/common";
import { Avatar } from "../components/ui";
import { CardView } from "./Cards";
import { jumbo, stickerById } from "./stickers";
import { timeOf } from "./layout";
import { feel } from "../lib/feel";

const LINK = /(https?:\/\/[^\s<>"]+[^\s<>".,:;!?)\]}'])/g;
/** Plain text with links and the people it names. React escapes the rest. */
function Text({ m, me }: { m: Shown; me?: string }) {
  const out: ReactNode[] = [];
  m.text.split(LINK).forEach((part, i) => {
    if (i % 2) {
      const here = part.startsWith(`${location.origin}/`);
      out.push(here ? <Link key={i} className="link" to={part.slice(location.origin.length)}>{part.slice(location.origin.length + 1)}</Link> : <a key={i} className="link" href={part} target="_blank" rel="noreferrer nofollow">{part}</a>);
    } else
      part.split(/(@[\p{L}\p{N}._-]+)/u).forEach((w, k) => out.push(k % 2 && m.mentions.length ? <span key={`${i}.${k}`} className={`ping ${me && m.mentions.includes(me) ? "me" : ""}`}>{w}</span> : w));
  });
  return <>{out}</>;
}

export interface MessageProps {
  m: Shown;
  head: boolean;
  last: boolean;
  me?: string;
  /** What the author is in this squad. */
  role?: SquadRole;
  /** DMs put your side on the right. */
  dm?: boolean;
  lit?: boolean;
  ticks?: "sent" | "seen";
  onReply?: (m: Shown) => void;
  onMenu?: (m: Shown) => void;
  onJump: (id: number) => void;
  onError: (e: unknown) => void;
}

export const Message = memo(function Message({ m, head, last, me, role, dm, lit, ticks, onReply, onMenu, onJump, onError }: MessageProps) {
  const mine = !!me && m.author === me;
  const bot = m.by !== "player";
  const press = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hold = {
    onTouchStart: () => (press.current = setTimeout(() => (feel("pop"), onMenu?.(m)), 420)),
    onTouchEnd: () => press.current && clearTimeout(press.current),
    onTouchMove: () => press.current && clearTimeout(press.current),
  };
  const react = (emoji: string, on: boolean) => void social.react(m.id, emoji, on).catch(onError);
  const real = m.id > 0 && !m.deleted;
  return (
    <article id={`m${m.id}`} className={`msg ${head ? "head" : ""} ${last ? "last" : ""} ${mine ? "own" : ""} ${dm ? "dm" : ""} ${bot ? "bot" : ""} ${lit ? "lit" : ""} ${m.sending ? "sending" : ""}`} {...(real && onMenu ? hold : {})} onContextMenu={(e) => real && onMenu && matchMedia("(pointer: coarse)").matches && e.preventDefault()}>
      <span className="msg-side">
        {head ? (
          bot ? (
            <img className="av" src={ART.mark} alt="" width={42} height={42} />
          ) : (
            <Link to={`/u/${m.author}`} tabIndex={-1} aria-hidden="true">
              <Avatar address={m.author} size={42} />
            </Link>
          )
        ) : (
          <time className="num">{timeOf(m.at)}</time>
        )}
      </span>
      <div className="msg-in">
        {head && (
          <header>
            {bot ? (
              <>
                <b>{m.by === "coach" ? "Coach" : PRODUCT}</b> <span className="chip-tag gold">{m.by === "coach" ? "AI" : "BOT"}</span>
              </>
            ) : (
              <>
                <Link to={`/u/${m.author}`} className={`by ${role ?? ""}`}>
                  {m.name || `${m.author.slice(0, 4)}…${m.author.slice(-4)}`}
                </Link>
                {role && role !== "friend" && <Key captain={role === "captain"} />}
                <KindTag a={m.author} />
              </>
            )}
            <time className="num">{timeOf(m.at)}</time>
            {!m.signed && !bot && <span className="old" title="Sent before messages were signed, so nobody can prove who wrote it">unsigned</span>}
          </header>
        )}
        {m.reply && (
          <button className="quote" onClick={() => onJump(m.reply!.id)}>
            <b>{m.reply.name || "Fighter"}</b> <span className="lines-1">{m.reply.gone ? "Deleted message" : m.reply.preview}</span>
          </button>
        )}
        <Body m={m} me={me} />
        {m.hash && (
          <span className="msg-tx">
            <TxLink hash={m.hash} label="On Stellar" />
          </span>
        )}
        {m.coach && <Coach c={m.coach} />}
        {m.failed && (
          <button className="msg-fail" onClick={m.retry}>
            Not sent. {m.failed} <b>Try again</b>
          </button>
        )}
        {m.reactions.length > 0 && (
          <span className="reacts">
            {m.reactions.map((r) => (
              <button key={r.emoji} aria-pressed={r.mine} aria-label={`${r.emoji}, ${r.count}`} disabled={!me} onClick={() => react(r.emoji, !r.mine)}>
                {r.emoji} <span className="num">{r.count}</span>
              </button>
            ))}
          </span>
        )}
        {ticks && <span className={`ticks ${ticks}`}>{ticks === "seen" ? "Read" : "Sent"}</span>}
      </div>
      {real && me && (
        <span className="msg-bar">
          {QUICK_REACTIONS.slice(0, 3).map((e) => (
            <button key={e} aria-label={`React ${e}`} onClick={() => react(e, true)}>
              {e}
            </button>
          ))}
          {onReply && (
            <button aria-label="Reply" onClick={() => onReply(m)}>
              <Icon d="M10 8V4L3 11l7 7v-4c5 0 8.5 1.6 11 5-1-5-4-10-11-11z" fill />
            </button>
          )}
          {onMenu && (
            <button aria-label="More" onClick={() => onMenu(m)}>
              <Icon d="M5 12h.01M12 12h.01M19 12h.01" w={3.4} />
            </button>
          )}
        </span>
      )}
    </article>
  );
});

function Body({ m, me }: { m: Shown; me?: string }) {
  if (m.deleted) return <p className="say gone">{m.deleted === "captain" ? "Removed by the captain" : "Deleted"}</p>;
  const sticker = m.sticker ? stickerById(m.sticker) : undefined;
  const big = !m.card && !m.sticker ? jumbo(m.text) : 0;
  return (
    <>
      {big ? <p className={`jumbo n${big}`}>{m.text}</p> : m.text && <p className="say">{<Text m={m} me={me} />}</p>}
      {sticker && <img className="sticker" src={sticker.src} alt={`${sticker.name} sticker`} width={168} height={168} />}
      {m.sticker && !sticker && <p className="say gone">A sticker this version doesn't have</p>}
      {m.card && <CardView card={m.card} />}
    </>
  );
}

/** What the coach looked up before it answered, as it was. */
function Coach({ c }: { c: NonNullable<Shown["coach"]> }) {
  const [open, setOpen] = useState(false);
  if (!c.steps.length && !c.error) return null;
  return (
    <span className="tools">
      {c.error && <span className="card-err">{c.error}</span>}
      {c.steps.length > 0 && (
        <button className="more quiet" aria-expanded={open} onClick={() => setOpen((x) => !x)}>
          {c.steps.length === 1 ? "1 lookup" : `${c.steps.length} lookups`}
        </button>
      )}
      {open && c.steps.map((s, i) => <code key={i}>{`${s.tool}(${JSON.stringify(s.input)})\n${s.output}`}</code>)}
    </span>
  );
}

export const Icon = ({ d, fill, w = 2, size = 20 }: { d: string; fill?: boolean; w?: number; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={fill ? "currentColor" : "none"} stroke={fill ? "none" : "currentColor"} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);
/** Whoever holds one of the vault's keys carries it beside their name. */
export const Key = ({ captain }: { captain?: boolean }) => (
  <span className={`key-mark ${captain ? "captain" : ""}`} title={captain ? "Captain, holds a key" : "Holds a key"}>
    <Icon size={15} w={2.4} d="M15 9a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM11 13v8M11 17h4M11 20h3" />
    <span className="sr-only">{captain ? "Captain, holds a key" : "Holds a key"}</span>
  </span>
);
