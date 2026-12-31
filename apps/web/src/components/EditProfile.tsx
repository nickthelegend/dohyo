import { actions } from "../lib/action";
/** Your face, name and a few words. Signed by the chat key, so nobody else can set them. */
import { useState } from "react";
import { SOCIAL_LIMITS, cleanName, cleanText } from "@dohyo/sdk";
import { LOOKS, PLAYABLE, asDrawn, faceOf, pictureOf } from "../fighters";
import { usePicture } from "../lib/names";
import { store, useStore, useTalk, useUnlock } from "../lib/social";
import { useWallet } from "../lib/wallet";

export function EditProfile({ address, onDone }: { address: string; onDone: () => void }) {
  const w = useWallet();
  const s = useStore();
  const { busy } = useUnlock();
  const talk = useTalk();
  const had = usePicture(address) || pictureOf(address);
  const [face0, look0] = [had.slice(0, 2), had.slice(2)];
  const [face, setFace] = useState(face0);
  const [look, setLook] = useState(look0);
  const [name, setName] = useState(w.name);
  // What you wrote before arrives once your chat is open; what you type here stays.
  const [bio, setBio] = useState<string | null>(null);
  const said = bio ?? s.me?.profile.bio ?? "";
  const [saving, setSaving] = useState(false);
  const [why, setWhy] = useState<string | null>(null);
  const picture = `${face}${look}`;
  const save = async () => {
    setSaving(true);
    setWhy(null);
    try {
      await talk(address, () => {
        const me = store.me?.profile;
        const now = { name: cleanName(name), bio: cleanText(bio ?? me?.bio ?? "", SOCIAL_LIMITS.bio), picture };
        return store.edit({
          ...(now.name !== me?.name ? { name: now.name } : {}),
          ...(now.bio !== me?.bio ? { bio: now.bio } : {}),
          ...(picture !== had ? { picture } : {}),
        });
      });
      onDone();
    } catch (e) {
      setWhy(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };
  return (
    <form className="edit" onSubmit={(e) => (e.preventDefault(), void actions.run(save))}>
      <figure className="edit-man">
        <img src={asDrawn(picture).ready} alt="" />
        <figcaption>{PLAYABLE[Number(face[1]) - 1][1]}</figcaption>
      </figure>
      <div className="edit-faces" role="group" aria-label="Your fighter">
        {PLAYABLE.map(([, called], i) => (
          <button key={called} type="button" aria-pressed={`f${i + 1}` === face} aria-label={called} onClick={() => setFace(`f${i + 1}`)}>
            <img className="av" src={faceOf(null, `f${i + 1}${look}`)} alt="" width={64} height={64} />
          </button>
        ))}
      </div>
      <div className="edit-looks" role="group" aria-label="Your colours">
        {LOOKS.map((l, i) => (
          <button key={l} type="button" aria-pressed={l === look} aria-label={`Colours ${i + 1}`} onClick={() => setLook(l)}>
            <img className="av" src={faceOf(null, `${face}${l}`)} alt="" width={40} height={40} />
          </button>
        ))}
      </div>
      <label>
        <b>Name</b>
        <input className="input" maxLength={SOCIAL_LIMITS.name} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" aria-invalid={!!why} aria-describedby="edit-why" />
      </label>
      {(why ?? s.nameless) && (
        <p className="card-err" id="edit-why" role="alert">
          {why ?? s.nameless}
        </p>
      )}
      <label>
        <b>About you</b>
        <textarea className="input call-text" maxLength={SOCIAL_LIMITS.bio} value={said} onChange={(e) => setBio(e.target.value)} />
      </label>
      <button className="btn lg block" disabled={saving || busy || !cleanName(name)}>
        {(saving || busy) && <span className="spinner" />} Save
      </button>
    </form>
  );
}
