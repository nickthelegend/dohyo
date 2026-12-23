/** Where you write: a field that grows, names after "@", the keyboard, the + menu, and one tap for 🔥 when it is empty. */
import { ART } from "../art";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { SOCIAL_LIMITS, SocialError, type CardRef, type Person } from "@dohyo/sdk";
import { social, store, type Shown } from "../lib/social";
import { useMedia } from "../lib/hooks";
import { KindTag } from "../components/common";
import { Avatar } from "../components/ui";
import type { WRITE } from "./layout";
import { Icon } from "./Message";
import { Picker, type Tab } from "./Picker";

export interface Plus {
  label: string;
  art: string;
  run: () => void;
}
interface Props {
  channel: string;
  label: string;
  people: Person[];
  reply: Shown | null;
  onUnreply: () => void;
  plus?: Plus[];
  /** Why nobody can write here, instead of the field. */
  closed?: ReactNode;
  /** Seconds between two messages of one person here. */
  slow?: number;
  onError: (e: unknown) => void;
  onSent: () => void;
}

/** What goes after "@": the name without spaces, so it reads back as one word. */
const handle = (p: Person) => p.name.replace(/\s+/g, "_");
const AT = /(^|\s)@([\p{L}\p{N}._-]*)$/u;

export function Composer({ channel, label, people, reply, onUnreply, plus = [], closed, slow = 0, onError, onSent }: Props) {
  const key = `agon:draft:${channel}`;
  const [text, setText] = useState(() => sessionStorage.getItem(key) ?? "");
  const [panel, setPanel] = useState<Tab | "plus" | null>(null);
  const [wait, setWait] = useState(0);
  const [pick, setPick] = useState(0);
  const field = useRef<HTMLTextAreaElement>(null);
  const typed = useRef(0);
  const touch = useMedia("(pointer: coarse)");
  const box = useRef<HTMLDivElement>(null);
  // A click on the channel's link brings you into its field with the page, at the end of what you had begun here. Not
  // where that would bring up a keyboard.
  const { state, key: visit } = useLocation();
  const write = !touch && !!(state as Partial<typeof WRITE> | null)?.write;
  useLayoutEffect(() => {
    const f = field.current;
    if (!write || !f) return;
    f.focus({ preventScroll: true });
    f.setSelectionRange(f.value.length, f.value.length);
  }, [write, visit]);

  useLayoutEffect(() => {
    const f = field.current;
    if (!f) return;
    f.style.height = "0";
    f.style.height = `${Math.min(f.scrollHeight, 168)}px`;
  }, [text]);
  useEffect(() => void (text ? sessionStorage.setItem(key, text) : sessionStorage.removeItem(key)), [key, text]);
  useEffect(() => {
    if (reply) field.current?.focus();
  }, [reply]);
  useEffect(() => {
    if (!wait) return;
    const t = setTimeout(() => setWait((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);
  useEffect(() => {
    if (!panel) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setPanel(null);
    const esc = (e: globalThis.KeyboardEvent) => e.key === "Escape" && setPanel(null);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => (document.removeEventListener("pointerdown", away), document.removeEventListener("keydown", esc));
  }, [panel]);

  const typing = AT.exec(text.slice(0, field.current?.selectionStart ?? text.length));
  const found = typing ? people.filter((p) => p.name && handle(p).toLowerCase().startsWith(typing[2].toLowerCase())).slice(0, 6) : [];
  const name = (p: Person) => {
    const f = field.current!;
    const at = f.selectionStart;
    const before = text.slice(0, at).replace(AT, `$1@${handle(p)} `);
    setText(before + text.slice(at));
    setPick(0);
    requestAnimationFrame(() => (f.focus(), f.setSelectionRange(before.length, before.length)));
  };

  const send = (m: { text?: string; sticker?: string; card?: CardRef }) => {
    const words = new Set((m.text ?? "").match(/@[\p{L}\p{N}._-]+/gu) ?? []);
    const mentions = people.filter((p) => p.name && words.has(`@${handle(p)}`)).map((p) => p.address).slice(0, SOCIAL_LIMITS.mentions);
    const to = reply ?? undefined;
    onUnreply();
    store.say(channel, { ...m, replyTo: to?.id, mentions }, to).then(
      () => setWait(slow),
      (e: unknown) => {
        if (e instanceof SocialError && e.code === "SLOW_DOWN") setWait(Math.ceil(e.retryAfter ?? 5));
        else onError(e);
      },
    );
    onSent();
  };
  const submit = () => {
    const t = text.trim();
    if (!t || wait) return;
    setText("");
    send({ text: t });
  };
  const onKey = (e: KeyboardEvent) => {
    if (found.length) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") return e.preventDefault(), setPick((p) => (p + (e.key === "ArrowDown" ? 1 : found.length - 1)) % found.length);
      if (e.key === "Enter" || e.key === "Tab") return e.preventDefault(), name(found[pick] ?? found[0]);
    }
    if (e.key === "Escape" && reply) onUnreply();
    if (e.key === "Enter" && !e.shiftKey && !touch && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };
  if (closed) return <div className="writer closed">{closed}</div>;
  const toggle = (p: typeof panel) => setPanel((x) => (x === p ? null : p));
  return (
    <div className="writer" ref={box}>
      {found.length > 0 && (
        <div className="names" role="listbox" aria-label="People">
          {found.map((p, i) => (
            <button key={p.address} role="option" aria-selected={i === pick} onPointerDown={(e) => (e.preventDefault(), name(p))}>
              <Avatar address={p.address} size={32} />
              <b>{p.name}</b>
              <KindTag a={p.address} />
            </button>
          ))}
        </div>
      )}
      {reply && (
        <div className="replying">
          <span className="lines-1">
            Reply to <b>{reply.name || "Fighter"}</b> {reply.text}
          </span>
          <button aria-label="Don't reply" onClick={onUnreply}>
            <Icon d="M6 6l12 12M18 6L6 18" />
          </button>
        </div>
      )}
      <div className="writer-row">
        {plus.length > 0 && (
          <button className="round" aria-label="Add something" aria-expanded={panel === "plus"} onClick={() => toggle("plus")}>
            <Icon d="M12 5v14M5 12h14" w={2.4} size={24} />
          </button>
        )}
        <div className="field">
          <textarea
            ref={field}
            rows={1}
            value={text}
            maxLength={SOCIAL_LIMITS.text}
            placeholder={label}
            aria-label={label}
            onChange={(e) => {
              setText(e.target.value);
              setPick(0);
              setPanel(null);
              if (Date.now() - typed.current > 3_500 && e.target.value.trim()) {
                typed.current = Date.now();
                void social.typing(channel).catch(() => undefined);
              }
            }}
            onKeyDown={onKey}
            onFocus={() => touch && setPanel(null)}
          />
          <button aria-label="Stickers and emoji" aria-expanded={panel === "stickers"} onClick={() => toggle("stickers")}>
            <Icon size={24} d="M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM8.2 14c.9 1.4 2.2 2.1 3.8 2.1s2.9-.7 3.8-2.100M9 9.600h.01M15 9.600h.01" w={2.1} />
          </button>
        </div>
        {wait ? (
          <span className="round wait num" role="status" aria-label={`Wait ${wait} seconds`}>
            {wait}
          </span>
        ) : text.trim() ? (
          <button className="round go" aria-label="Send" onClick={submit}>
            <Icon d="M12 19V5M5.5 11.500L12 5l6.5 6.5" w={2.6} size={24} />
          </button>
        ) : (
          <button className="round fire" aria-label="Send 🔥" onClick={() => send({ text: "🔥" })}>
            🔥
          </button>
        )}
      </div>
      {panel === "plus" && (
        <div className="plus" role="menu">
          {[...plus, { label: "Sticker", art: ART.cheer, run: () => setPanel("stickers") }].map((p) => (
            <button key={p.label} role="menuitem" onClick={() => (setPanel(null), p.run())}>
              <img src={p.art} alt="" width={56} height={56} />
              {p.label}
            </button>
          ))}
        </div>
      )}
      {(panel === "stickers" || panel === "emoji") && (
        <Picker
          start={panel}
          onSticker={(id) => {
            setPanel(null);
            send({ sticker: id });
          }}
          onEmoji={(e) => {
            const f = field.current;
            const at = f?.selectionStart ?? text.length;
            setText(text.slice(0, at) + e + text.slice(f?.selectionEnd ?? at));
          }}
        />
      )}
    </div>
  );
}
