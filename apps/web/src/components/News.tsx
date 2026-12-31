/** News that arrives while you are somewhere else in the app: one card at the top for a few seconds, a tap leads there. */
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useReducedMotion } from "motion/react";
import { ART } from "../art";
import { noticeOf, pathOf } from "../lib/people";
import { feel } from "../lib/feel";
import { store } from "../lib/social";
import { KindTag, nameOf, useNames } from "./common";
import { AnimatePresence, m, SPRING } from "./motion";
import { Avatar } from "./ui";

interface Item {
  key: string;
  who?: string;
  title?: string;
  says: string;
  quote?: string;
  to: string;
}
const SHOWN_MS = 6_000;

export function News() {
  const [item, setItem] = useState<Item | null>(null);
  const names = useNames();
  const still = useReducedMotion();
  const { pathname } = useLocation();
  const here = useRef(pathname);
  here.current = pathname;
  useEffect(
    () =>
      store.onNews((e) => {
        if (e.type === "message") {
          const { message: x } = e;
          // Squads have their badges; a letter to you is worth a line on any page.
          if (!x.channel.startsWith("dm:") || x.author === store.account || store.showing(x.channel) || store.me?.mutedPeople.includes(x.author) || store.channel(x.channel)?.muted) return;
          const d = store.me?.dms.find((y) => y.id === x.channel);
          if (d?.state === "request") return; // that one arrives as a notification
          return setItem({ key: `m${x.id}`, who: x.author, title: x.name, says: "", quote: x.text || (x.sticker ? "Sticker" : "A fight"), to: pathOf(x.channel) });
        }
        const { notice: n } = e;
        const w = noticeOf(n);
        if (here.current === "/notices" || here.current === w.to.split("#")[0] || (n.channel && store.showing(n.channel))) return;
        setItem({ key: `n${n.id}`, who: n.who?.address, title: n.who?.name, ...w });
      }),
    [],
  );
  useEffect(() => {
    if (!item) return;
    feel("ping");
    const t = setTimeout(() => setItem(null), SHOWN_MS);
    return () => clearTimeout(t);
  }, [item]);
  // Whoever goes there by themselves has read it.
  useEffect(() => setItem((x) => (x && (x.to.split("#")[0] === pathname || pathname === "/notices") ? null : x)), [pathname]);
  return (
    <div className="news" role="status">
      <AnimatePresence mode="popLayout">
        {item && (
          <m.div key={item.key} initial={{ opacity: 0, y: still ? 0 : -24 }} animate={{ opacity: 1, y: 0, transition: SPRING }} exit={{ opacity: 0, y: still ? 0 : -16, transition: { duration: 0.16 } }}>
            <Link to={item.to} onClick={() => setItem(null)}>
              {item.who ? <Avatar address={item.who} size={44} /> : <img src={ART.bell} alt="" width={44} height={44} />}
              <span className="grow">
                <b className="lines-1">
                  {item.who && (item.title || nameOf(names, item.who))} <KindTag a={item.who} /> {item.says}
                </b>
                {item.quote && <span className="lines-1">{item.quote}</span>}
              </span>
            </Link>
            <button aria-label="Close" onClick={() => setItem(null)}>
              ✕
            </button>
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
