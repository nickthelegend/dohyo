/** The sticker and emoji keyboard: search, what you used last, your favourites, and both packs. */
import { useEffect, useMemo, useRef, useState } from "react";
import { PACKS, emojiGroups, findStickers, remember, remembered, stickerById, toggleFav, type EmojiGroup, type Sticker } from "./stickers";
import { Icon } from "./Message";

export type Tab = "stickers" | "emoji";
interface Props {
  start?: Tab;
  /** Left out where only an emoji fits, as in a reaction. */
  onSticker?: (id: string) => void;
  onEmoji: (e: string) => void;
}

export function Picker({ start = "stickers", onSticker, onEmoji }: Props) {
  const [tab, setTab] = useState<Tab>(onSticker ? start : "emoji");
  const [q, setQ] = useState("");
  return (
    <div className="picker">
      <div className="picker-top">
        <label className="picker-find">
          <Icon d="M20 20l-4.2-4.2M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14z" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tab === "emoji" ? "Find an emoji" : "Find a sticker"} aria-label={tab === "emoji" ? "Find an emoji" : "Find a sticker"} />
        </label>
        {onSticker && (
          <div className="picker-tabs" role="group" aria-label="Keyboard">
            <button aria-pressed={tab === "stickers"} onClick={() => (setTab("stickers"), setQ(""))}>
              Stickers
            </button>
            <button aria-pressed={tab === "emoji"} onClick={() => (setTab("emoji"), setQ(""))}>
              Emoji
            </button>
          </div>
        )}
      </div>
      {tab === "stickers" && onSticker ? <Stickers q={q} onPick={onSticker} /> : <Emoji q={q} onPick={onEmoji} />}
    </div>
  );
}

function Stickers({ q, onPick }: { q: string; onPick: (id: string) => void }) {
  const [favs, setFavs] = useState(() => remembered("favs"));
  const [recent] = useState(() => remembered("stickers"));
  const known = (ids: string[]) => ids.flatMap((id) => stickerById(id) ?? []);
  const groups: [string, Sticker[]][] = q.trim()
    ? [["Found", findStickers(q)]]
    : ([["Favourites", known(favs)], ["Recent", known(recent).slice(0, 8)], ...PACKS.map((p) => [p.name, p.list.filter((x, i) => p.list.findIndex((y) => y.src === x.src) === i)])] as [string, Sticker[]][]);
  const shown = groups.filter(([, l]) => l.length);
  return (
    <div className="picker-list">
      {!shown.length && <p className="picker-none">No sticker for “{q.trim()}”</p>}
      {shown.map(([name, list]) => (
        <section key={name} aria-label={name}>
          <h4>{name}</h4>
          <div className="picker-stickers">
            {list.map((s) => (
              <span key={s.id}>
                <button
                  className="st"
                  aria-label={`Send ${s.name}`}
                  onClick={() => {
                    remember("stickers", s.id);
                    onPick(s.id);
                  }}
                >
                  <img src={s.src} alt="" width={76} height={76} loading="lazy" />
                </button>
                <button className="fav" aria-pressed={favs.includes(s.id)} aria-label={`${s.name} is a favourite`} onClick={() => setFavs(toggleFav(s.id))}>
                  <Icon size={15} fill={favs.includes(s.id)} d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z" />
                </button>
              </span>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function Emoji({ q, onPick }: { q: string; onPick: (e: string) => void }) {
  const [groups, setGroups] = useState<EmojiGroup[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [recent] = useState(() => remembered("emoji"));
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    emojiGroups().then(setGroups, () => setFailed(true));
  }, []);
  const find = q.trim().toLowerCase();
  const found = useMemo(() => (find && groups ? groups.flatMap((g) => g.list.filter((e) => e[2].includes(find))).slice(0, 160) : null), [find, groups]);
  if (failed) return <p className="picker-none">The emoji didn't load. Close this and try again.</p>;
  if (!groups) return <div className="picker-list" role="status" aria-label="Loading emoji" />;
  const cell = ([e, name]: EmojiGroup["list"][number]) => (
    <button
      key={e}
      aria-label={name}
      title={name}
      onClick={() => {
        remember("emoji", e, 18);
        onPick(e);
      }}
    >
      {e}
    </button>
  );
  if (found) return <div className="picker-list">{found.length ? <div className="picker-emoji">{found.map(cell)}</div> : <p className="picker-none">No emoji for “{q.trim()}”</p>}</div>;
  return (
    <>
      <div className="picker-list" ref={list}>
        {recent.length > 0 && (
          <section aria-label="Recent">
            <h4>Recent</h4>
            <div className="picker-emoji">{recent.map((e) => cell([e, e, ""]))}</div>
          </section>
        )}
        {groups.map((g) => (
          <section key={g.key} data-g={g.key} aria-label={g.name}>
            <h4>{g.name}</h4>
            <div className="picker-emoji">{g.list.map(cell)}</div>
          </section>
        ))}
      </div>
      <div className="picker-jump" role="group" aria-label="Emoji groups">
        {groups.map((g) => (
          <button key={g.key} aria-label={g.name} title={g.name} onClick={() => list.current?.querySelector(`[data-g="${g.key}"]`)?.scrollIntoView({ block: "start" })}>
            {g.list[0][0]}
          </button>
        ))}
      </div>
    </>
  );
}
