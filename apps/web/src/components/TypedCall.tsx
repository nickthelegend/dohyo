/** The fight as a line to type. It only sets up the desk; the button still has to be pressed. */
import { useEffect, useRef, useState } from "react";
import { EXAMPLES, readCall, type Typed } from "../lib/typed";

export function TypedCall({ onCall }: { onCall: (t: Typed) => void }) {
  const [text, setText] = useState("");
  const [no, setNo] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null), answer = useRef<HTMLParagraphElement>(null);
  // In braces: scrolling gives back a promise in newer browsers, and React would take it for something to call.
  useEffect(() => {
    answer.current?.scrollIntoView({ block: "nearest" });
  }, [no]);
  const say = (line: string) => {
    const r = readCall(line);
    if ("no" in r) return setNo(r.no);
    setNo(null);
    setText("");
    // On a phone the keyboard would stand over what just changed.
    field.current?.blur();
    onCall(r.call);
  };
  return (
    <form className="typed" onSubmit={(e) => (e.preventDefault(), say(text))}>
      <input ref={field} aria-label="Type your fight" aria-invalid={no !== null} placeholder={`Or type: ${EXAMPLES[0]}`} value={text} onChange={(e) => (setText(e.target.value), setNo(null))} maxLength={60} enterKeyHint="done" autoComplete="off" autoCapitalize="off" spellCheck={false} />
      {text && <button className="typed-go">Set</button>}
      {no !== null && (
        <p ref={answer} className="typed-no" role="alert">
          <b>{no || "Try one of these"}</b>
          {EXAMPLES.map((x) => (
            <button key={x} type="button" onClick={() => say(x)}>
              {x}
            </button>
          ))}
        </p>
      )}
    </form>
  );
}
