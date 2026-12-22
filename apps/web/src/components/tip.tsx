/** The name of a picture button, beside it, on hover and on keyboard focus. One layer for everything with `data-tip`. */
import { useEffect, useState } from "react";

export function Tips() {
  const [at, setAt] = useState<{ x: number; y: number; text: string } | null>(null);
  useEffect(() => {
    const show = (e: Event) => {
      const el = (e.target as Element | null)?.closest?.<HTMLElement>("[data-tip]");
      // A finger has no hover, and a click with the mouse isn't keyboard focus.
      if (!el?.dataset.tip || (e.type === "focusin" && !el.matches(":focus-visible")) || (e instanceof PointerEvent && e.pointerType === "touch")) return setAt(null);
      const r = el.getBoundingClientRect();
      setAt({ x: r.right + 8, y: r.top + r.height / 2, text: el.dataset.tip });
    };
    const hide = () => setAt(null);
    document.addEventListener("pointerover", show);
    document.addEventListener("focusin", show);
    for (const t of ["pointerdown", "focusout", "scroll"]) document.addEventListener(t, hide, true);
    return () => {
      document.removeEventListener("pointerover", show);
      document.removeEventListener("focusin", show);
      for (const t of ["pointerdown", "focusout", "scroll"]) document.removeEventListener(t, hide, true);
    };
  }, []);
  return at && <span className="tip" aria-hidden="true" style={{ left: at.x, top: at.y }}>{at.text}</span>;
}
