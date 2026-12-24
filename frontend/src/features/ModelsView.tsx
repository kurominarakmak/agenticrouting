import { useState } from "react";
import { api, type Snapshot } from "../api";
import {
  Badge,
  EmptyState,
  Icon,
  PageHeading,
  Panel,
} from "../components/System";
import { Button } from "../vendor/Button";
import { Json } from "../renderers";
import { BudgetSummary } from "../components/BudgetSummary";
export function ModelsView({
  snapshot,
  token,
  discover,
  settings,
}: {
  snapshot: Snapshot | null;
  token: string;
  discover: () => Promise<void>;
  settings: () => void;
}) {
  const [pending, setPending] = useState(false),
    [result, setResult] = useState<{ error?: string } | null>(null);
  async function run() {
    if (pending) return;
    setPending(true);
    setResult(null);
    try {
      await discover();
      setResult({});
    } catch (e) {
      setResult({ error: String(e) });
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <PageHeading
        label="Infrastructure"
        title="Models & Harnesses"
        description="See which runtimes are ready and where your requests can go."
        action={
          <Button variant="outline" onClick={settings}>
            <Icon name="settings" />
            Provider settings
          </Button>
        }
      />
      <div className="models-actions">
        <Button
          variant="outline"
          disabled={pending || !snapshot}
          onClick={() => void run()}
        >
          <Icon name="pulse" />
          {pending ? "Refreshing…" : "Refresh inventory"}
        </Button>
        {result &&
          (result.error ? (
            <span role="alert">{result.error}</span>
          ) : (
            <small role="status">Inventory refreshed.</small>
          ))}
      </div>
      {typeof snapshot?.registry.observed_at === "number" && (
        <small className="inventory-date">
          Last checked{" "}
          <time
            dateTime={new Date(
              snapshot.registry.observed_at * 1000,
            ).toISOString()}
          >
            {new Date(snapshot.registry.observed_at * 1000).toLocaleString()}
          </time>
        </small>
      )}
      <BudgetSummary runtimes={snapshot?.registry.runtimes} />
      <Panel
        icon="models"
        title="Execution runtimes"
        description="Availability comes from your connected workspace."
      >
        {!snapshot ? (
          <p role="status">Loading runtimes…</p>
        ) : !snapshot.registry.runtimes.length ? (
          <EmptyState icon="models" title="No runtimes reported." />
        ) : (
          snapshot.registry.runtimes
            .slice()
            .sort((a, b) => Number(b.available) - Number(a.available))
            .map((r) => (
              <article className="record-row model-inventory-row" key={r.id}>
                <div className="record-heading">
                  <strong>{r.name}</strong>
                  <Badge tone={r.available ? "ready" : "attention"}>
                    {r.available ? "Ready" : "Setup needed"}
                  </Badge>
                </div>
                <p>
                  {r.available
                    ? r.models?.join(", ") || r.model || r.authentication
                    : r.authentication}
                </p>
                <Json value={r} label="Runtime details" />
              </article>
            ))
        )}
      </Panel>
      <Panel
        icon="plug"
        title="Configured provider adapters"
        description="A configured model is not proof that its endpoint is reachable."
      >
        {snapshot && !snapshot.registry.providers?.length && (
          <EmptyState
            icon="plug"
            title="No providers configured."
            action={
              <Button variant="outline" onClick={settings}>
                Manage providers
              </Button>
            }
          />
        )}
        {snapshot?.registry.providers?.map((p) => (
          <article className="record-row" key={p.id}>
            <div className="record-heading">
              <strong>{p.name}</strong>
              <Badge tone={p.availability === "observed" ? "ready" : "neutral"}>
                {p.availability === "observed"
                  ? "Connection verified"
                  : p.availability === "unknown"
                    ? "Connection unverified"
                    : "Unavailable"}
              </Badge>
            </div>
            <p>
              {p.models.map((m) => m.id).join(", ") ||
                "No models discovered or configured."}
            </p>
            <details>
              <summary>Connection and limits</summary>
              <p>
                {p.provider_type} · {p.base_url}
              </p>
              <p>
                {p.discovery} · {p.authentication} · {p.billing} · quota{" "}
                {p.quota}
              </p>
              <p>
                Requests per task: {p.task_call_limit}
                {p.budget_calls
                  ? ` · total provider cap: ${p.budget_calls}`
                  : ""}
              </p>
              <Json value={p.models} label="Model sources" />
              {p.enabled && (
                <ModelProbe
                  token={token}
                  provider={p.id}
                  models={
                    snapshot?.settings.orchestration?.providers[p.id]?.models ??
                    []
                  }
                />
              )}
            </details>
          </article>
        ))}
      </Panel>
      <Json value={snapshot?.routing_history} label="Routing decisions" />
    </>
  );
}

function ModelProbe({
  token,
  provider,
  models,
}: {
  token: string;
  provider: string;
  models: string[];
}) {
  const [model, setModel] = useState("");
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState("");
  const selected = models.includes(model) ? model : (models[0] ?? "");
  if (!models.length) return null;
  return (
    <div className="models-actions">
      <label>
        Test model{" "}
        <select
          value={selected}
          disabled={pending}
          onChange={(event) => {
            setModel(event.target.value);
            setStatus("");
          }}
        >
          {models.map((id) => (
            <option key={id}>{id}</option>
          ))}
        </select>
      </label>
      <Button
        disabled={pending}
        onClick={async () => {
          setPending(true);
          setStatus("");
          try {
            const result = await api<{ elapsed_seconds: number }>(
              token,
              "/api/models/verify",
              { provider, model: selected },
            );
            setStatus(`Inference verified in ${result.elapsed_seconds}s.`);
          } catch (error) {
            setStatus(String(error));
          } finally {
            setPending(false);
          }
        }}
      >
        {pending ? "Testing…" : "Test inference · 1 request"}
      </Button>
      {status && <small role="status">{status}</small>}
    </div>
  );
}
