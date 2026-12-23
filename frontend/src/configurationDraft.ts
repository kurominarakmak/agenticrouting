import { useRef, useState, type SetStateAction } from "react";
import type { OrchestrationSettings, Snapshot } from "./api";

type Settings = Snapshot["settings"];
type Edit = {
  value: OrchestrationSettings;
  base: OrchestrationSettings;
  revision: number;
};
type Transport = (
  settings: OrchestrationSettings,
  expected: number,
  onConflict: () => void,
) => Promise<unknown>;
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/** One editor per authenticated workspace. Never persist draft values, secret references or permissions to the browser. */
export function useConfigurationDraft(
  current: OrchestrationSettings | undefined,
  revision: number | undefined,
) {
  const [edit, setEdit] = useState<Edit | null>(null),
    [saving, setSaving] = useState(false);
  const [blocked, setBlocked] = useState(false),
    [notice, setNotice] = useState("");
  const [newProviderId, setNewProviderId] = useState("");
  const inFlight = useRef(false);
  const draft = edit?.value ?? current;
  const versioned =
    typeof revision === "number" &&
    Number.isSafeInteger(revision) &&
    revision >= 0;
  const dirty = !!edit && (!same(edit.value, current) || blocked);
  const serverMoved =
    !!edit && (edit.revision !== revision || !same(edit.base, current));
  const conflict = dirty && (blocked || serverMoved);
  function update(next: SetStateAction<OrchestrationSettings>) {
    if (!current || revision === undefined) return;
    setNotice("");
    setEdit((prev) => {
      const before = prev?.value ?? current,
        value = typeof next === "function" ? next(before) : next;
      return same(value, current) && !blocked
        ? null
        : {
            value,
            base: prev?.base ?? current,
            revision: prev?.revision ?? revision,
          };
    });
  }
  function discard() {
    setEdit(null);
    setBlocked(false);
    setNotice("Unsaved changes discarded.");
  }
  async function persist(send: Transport) {
    if (!edit || !dirty || conflict || !versioned || inFlight.current) return;
    const submitted = edit;
    inFlight.current = true;
    setSaving(true);
    setNotice("");
    let rejected = false;
    try {
      // Public readback booleans are not provider configuration or grant inputs.
      const providers = Object.fromEntries(
        Object.entries(submitted.value.providers).map(([id, spec]) => {
          const { credential_configured: _readback, ...fields } = spec;
          return [id, fields];
        }),
      );
      const result = await send(
        { ...submitted.value, providers },
        submitted.revision,
        () => {
          rejected = true;
          setBlocked(true);
        },
      );
      const observed = result as Partial<Settings> | undefined;
      if (
        observed?.orchestration &&
        typeof observed.orchestration_revision === "number"
      ) {
        const server = observed.orchestration,
          rev = observed.orchestration_revision;
        setEdit((prev) =>
          !prev || prev === submitted
            ? null
            : { ...prev, base: server, revision: rev },
        );
        setBlocked(false);
        setNotice("Changes saved.");
      } else if (!rejected)
        setNotice("Changes were not confirmed. Your draft is still here.");
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }
  return {
    draft,
    update,
    dirty,
    conflict,
    saving,
    canSave: dirty && !conflict && versioned && !saving,
    waitingForCurrent: blocked && !serverMoved,
    discard,
    persist,
    newProviderId,
    setNewProviderId,
    message: conflict
      ? "Configuration changed while you were editing. Your unsaved values are still shown. Discard them to use the saved configuration."
      : saving
        ? "Saving changes…"
        : !versioned
          ? "The service has not supplied an editable configuration revision."
          : dirty
            ? notice || "Unsaved changes"
            : notice || "Settings up to date",
  };
}
export type ConfigurationEditor = ReturnType<typeof useConfigurationDraft>;
