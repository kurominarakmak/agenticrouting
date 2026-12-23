import type { ProviderModel, ProviderSpec } from "../../api";
import { CommaListInput } from "../../components/CommaListInput";
import { ModelEffortsEditor } from "./ModelEffortsEditor";
interface Props {
  id: string;
  spec: ProviderSpec;
  found?: ProviderModel;
  onChange: (patch: Partial<ProviderSpec>) => void;
}

export function ProviderAdapterEditor({ id, spec, found, onChange }: Props) {
  const models = spec.models || [];
  return (
    <article className="provider-editor">
      <div className="settings-row">
        <strong>{id}</strong>
        <span className="badge">{found?.availability || "not probed"}</span>
        <label className="setting-check">
          <input
            type="checkbox"
            checked={!!spec.enabled}
            onChange={(e) => onChange({ enabled: e.target.checked })}
          />{" "}
          Enabled
        </label>
      </div>
      <label>
        Adapter{" "}
        <select
          aria-label={`${id} adapter`}
          value={spec.type}
          onChange={(e) =>
            onChange({
              type: e.target.value as ProviderSpec["type"],
            })
          }
        >
          {[
            "ollama",
            "lmstudio",
            "openai-compatible",
            "openai",
            "anthropic",
          ].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </label>
      <label>
        Base URL{" "}
        <input
          aria-label={`${id} base URL`}
          value={spec.base_url}
          onChange={(e) => onChange({ base_url: e.target.value })}
        />
      </label>
      <label>
        Exact model IDs{" "}
        <CommaListInput
          aria-label={`${id} model IDs`}
          items={models}
          onItemsChange={(next) => onChange({ models: next })}
          placeholder="model id, another exact id"
        />
      </label>
      <div className="settings-grid">
        <label>
          Call cap per task{" "}
          <input
            type="number"
            min={1}
            max={100}
            value={spec.task_call_limit ?? 8}
            onChange={(e) =>
              onChange({
                task_call_limit: Number(e.target.value),
              })
            }
          />
        </label>
        <label>
          Max output tokens{" "}
          <input
            type="number"
            min={1}
            max={8192}
            value={spec.max_output_tokens ?? 1200}
            onChange={(e) =>
              onChange({
                max_output_tokens: Number(e.target.value),
              })
            }
          />
        </label>
        <label>
          Temperature{" "}
          <input
            type="number"
            min={0}
            max={2}
            step="any"
            value={spec.temperature ?? 0}
            onChange={(e) =>
              onChange({
                temperature: Number(e.target.value),
              })
            }
          />
        </label>
        <label>
          Top p{" "}
          <input
            type="number"
            min={0}
            max={1}
            step="any"
            value={spec.top_p ?? 1}
            onChange={(e) => onChange({ top_p: Number(e.target.value) })}
          />
        </label>
        {spec.remote && (
          <label>
            Provider request budget{" "}
            <input
              type="number"
              min={1}
              value={spec.budget_calls ?? 1}
              onChange={(e) =>
                onChange({
                  budget_calls: Number(e.target.value),
                })
              }
            />
          </label>
        )}
        <label>
          Owner secret reference{" "}
          <input
            aria-label={`${id} owner secret reference`}
            value={spec.secret_ref || ""}
            placeholder={
              spec.credential_configured
                ? "configured; leave blank to keep"
                : "filename#KEY"
            }
            onChange={(e) =>
              onChange({
                secret_ref: e.target.value || undefined,
              })
            }
          />
        </label>
      </div>
      <label className="setting-check">
        <input
          type="checkbox"
          checked={!!spec.remote}
          onChange={(e) =>
            onChange({
              remote: e.target.checked,
              ...(e.target.checked
                ? {}
                : {
                    share_context: false,
                    metered: false,
                    consent: false,
                  }),
            })
          }
        />{" "}
        Remote provider (HTTPS required)
      </label>
      {spec.remote && (
        <div className="settings-grid">
          <label className="setting-check">
            <input
              type="checkbox"
              checked={!!spec.share_context}
              onChange={(e) => onChange({ share_context: e.target.checked })}
            />{" "}
            Allow scoped private context sharing
          </label>
          <label className="setting-check">
            <input
              type="checkbox"
              checked={!!spec.metered}
              onChange={(e) =>
                onChange({
                  metered: e.target.checked,
                  ...(e.target.checked ? {} : { consent: false }),
                })
              }
            />{" "}
            Metered billing
          </label>
          <label className="setting-check">
            <input
              type="checkbox"
              checked={!!spec.consent}
              onChange={(e) => onChange({ consent: e.target.checked })}
            />{" "}
            Confirm spend consent
          </label>
        </div>
      )}
      {spec.type === "openai-compatible" && (
        <label>
          Reasoning parameter{" "}
          <select
            value={spec.reasoning_parameter || ""}
            onChange={(e) =>
              onChange({
                reasoning_parameter: e.target.value || undefined,
              })
            }
          >
            <option value="">Unsupported / none</option>
            <option value="reasoning_effort">reasoning_effort</option>
          </select>
        </label>
      )}
      <ModelEffortsEditor
        provider={id}
        configured={models}
        observed={(found?.models ?? [])
          .filter((m) => m.source === "endpoint")
          .map((m) => m.id)}
        byModel={spec.reasoning_efforts_by_model ?? {}}
        update={(value) => onChange({ reasoning_efforts_by_model: value })}
      />

      <p className="subtle">
        {found?.discovery ||
          "Availability unknown until you refresh discovery."}{" "}
        · quota {found?.quota || "not reported"} ·{" "}
        {found?.authentication || "authentication not verified"}
      </p>
    </article>
  );
}
