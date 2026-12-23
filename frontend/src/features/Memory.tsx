import { useRef, useState } from "react";
import { Button } from "../vendor/Button";
export function Memory({
  save,
}: {
  save: (data: unknown) => Promise<unknown>;
}) {
  const [text, setText] = useState(""),
    [kind, setKind] = useState("preference"),
    [frontier, setFrontier] = useState(false);
  const inFlight = useRef(false),
    changed = useRef(0);
  const [saving, setSaving] = useState(false),
    [saved, setSaved] = useState(false);
  return (
    <form
      className="card note-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (inFlight.current || !text.trim()) return;
        inFlight.current = true;
        setSaving(true);
        setSaved(false);
        const draft = changed.current;
        try {
          if (await save({ kind, text, share_frontier: frontier })) {
            if (draft === changed.current) setText("");
            setSaved(true);
          }
        } finally {
          inFlight.current = false;
          setSaving(false);
        }
      }}
    >
      <h2>Save a workspace note</h2>
      <select
        aria-label="Memory type"
        value={kind}
        onChange={(e) => {
          changed.current++;
          setSaved(false);
          setKind(e.target.value);
        }}
      >
        {["preference", "evidence", "skill"].map((k) => (
          <option key={k}>{k}</option>
        ))}
      </select>
      <textarea
        aria-label="Memory content"
        value={text}
        onChange={(e) => {
          changed.current++;
          setSaved(false);
          setText(e.target.value);
        }}
        required
        maxLength={4000}
      />
      <label>
        <input
          type="checkbox"
          checked={frontier}
          onChange={(e) => {
            changed.current++;
            setSaved(false);
            setFrontier(e.target.checked);
          }}
        />{" "}
        Share with remote models
      </label>
      <Button variant="outline" type="submit" disabled={saving || !text.trim()}>
        Save memory
      </Button>
      {saving ? (
        <small role="status">Saving note…</small>
      ) : saved ? (
        <small role="status">Note saved.</small>
      ) : null}
    </form>
  );
}
