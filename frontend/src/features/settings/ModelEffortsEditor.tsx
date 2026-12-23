import { useState } from "react";
import { CommaListInput } from "../../components/CommaListInput";

interface Props {
  provider: string;
  configured: string[];
  observed: string[];
  byModel: Record<string, string[]>;
  update: (value: Record<string, string[]>) => void;
}
/** This selector chooses a configuration field, never an inference model or an authorization. */
export function ModelEffortsEditor({
  provider,
  configured,
  observed,
  byModel,
  update,
}: Props) {
  const [chosen, select] = useState<string>();
  const configuredIds = [...new Set(configured)],
    configuredSet = new Set(configuredIds);
  const observedIds = [...new Set(observed)].filter(
    (id) => !configuredSet.has(id),
  );
  const known = new Set([...configuredIds, ...observedIds]);
  const savedIds = Object.keys(byModel).filter((id) => !known.has(id));
  const groups: [string, string[]][] = [
    ["Configured model IDs", configuredIds],
    ["Observed model IDs", observedIds],
    ["Other saved declarations", savedIds],
  ];
  const ids = [...known, ...savedIds];
  const active = chosen ?? ids[0] ?? "",
    exists = !!active && ids.includes(active);
  return (
    <div className="model-efforts-editor">
      <label>
        Model for effort settings
        <select
          aria-label={provider + " model for reasoning efforts"}
          value={active}
          disabled={!ids.length}
          onChange={(e) => select(e.currentTarget.value)}
        >
          {!active && <option value="">Enter a model ID first</option>}
          {active && !exists && (
            <option disabled value={active}>
              {active} (no longer listed)
            </option>
          )}
          {groups.map(([label, names]) => {
            return names.length ? (
              <optgroup key={label} label={label}>
                {names.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </optgroup>
            ) : null;
          })}
        </select>
      </label>
      <label>
        Reasoning efforts for this model
        <CommaListInput
          aria-label={provider + " reasoning efforts"}
          disabled={!exists}
          items={exists ? byModel[active] || [] : []}
          onItemsChange={(items) => {
            if (exists) update({ ...byModel, [active]: items });
          }}
          placeholder={exists ? "low, medium, high" : "Choose a model first"}
        />
      </label>
      <small className="subtle">
        These are declared options for this model. Choosing it here does not
        change routing or contact the provider.
      </small>
    </div>
  );
}
