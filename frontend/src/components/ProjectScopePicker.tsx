import type { RefObject } from "react";
import { ComposerPicker } from "./ComposerPicker";

export interface ProjectRule {
  upstream: string;
  instructions: string;
}
interface ProjectScopePickerProps {
  detailsRef: RefObject<HTMLDetailsElement>;
  primary: string;
  available: string[];
  additional: string[];
  dependencies: Record<string, string>;
  instructions: Record<string, string>;
  onSelection: (name: string, included: boolean) => void;
  onDependency: (name: string, upstream: string) => void;
  onInstructions: (name: string, note: string) => void;
}

/** Expose precise, editable per-project scope; the compact composer summary is read-only. */
export function ProjectScopePicker({
  detailsRef,
  ...scope
}: ProjectScopePickerProps) {
  return (
    <ComposerPicker
      className="project-picker"
      detailsRef={detailsRef}
      title="Project options"
      lazy
      summary={
        scope.additional.length
          ? scope.additional.length + 1 + " projects"
          : "Add projects"
      }
    >
      <ProjectScopeForm {...scope} />
    </ComposerPicker>
  );
}

function ProjectScopeForm({
  primary,
  available,
  additional,
  dependencies,
  instructions,
  onSelection,
  onDependency,
  onInstructions,
}: Omit<ProjectScopePickerProps, "detailsRef">) {
  const selected = [primary, ...additional];
  return (
    <fieldset className="model-panel project-panel">
      <legend className="sr-only">Additional repositories</legend>
      <div className="picker-identity">
        <small>Primary repository</small>
        <strong>{primary}</strong>
      </div>
      <p>Each project gets its own patch and approvals.</p>
      {available
        .filter((name) => name !== primary)
        .map((name) => (
          <label key={name}>
            <input
              type="checkbox"
              checked={additional.includes(name)}
              onChange={(e) => onSelection(name, e.target.checked)}
            />
            {name}
          </label>
        ))}
      {additional.length > 0 &&
        selected.map((name) => (
          <ProjectRuleEditor
            key={name}
            name={name}
            selected={selected}
            rule={{
              upstream: dependencies[name] || "",
              instructions: instructions[name] || "",
            }}
            onUpstream={(value) => onDependency(name, value)}
            onNote={(value) => onInstructions(name, value)}
          />
        ))}
    </fieldset>
  );
}

/** Each selected repository has its own optional dependency and instruction, never a global override. */
function ProjectRuleEditor({
  name,
  selected,
  rule,
  onUpstream,
  onNote,
}: {
  name: string;
  selected: string[];
  rule: ProjectRule;
  onUpstream: (value: string) => void;
  onNote: (value: string) => void;
}) {
  return (
    <details className="project-options">
      <summary>Configure {name}</summary>
      <label>
        Wait for verified patch from
        <select
          aria-label={`Upstream repository for ${name}`}
          value={rule.upstream}
          onChange={(e) => onUpstream(e.target.value)}
        >
          <option value="">No dependency</option>
          {selected
            .filter((upstream) => upstream !== name)
            .map((upstream) => (
              <option key={upstream} value={upstream}>
                {upstream}
              </option>
            ))}
        </select>
      </label>
      <label>
        Agent instructions
        <textarea
          aria-label={`Agent instructions for ${name}`}
          maxLength={2000}
          value={rule.instructions}
          onChange={(e) => onNote(e.target.value)}
        />
      </label>
    </details>
  );
}
