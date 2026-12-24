import { useEffect, useState } from "react";
import { api } from "../api";
import { Button } from "../vendor/Button";

type RecordDraft = {
  id?: string;
  revision?: number;
  repo: string;
  kind: string;
  status: string;
  title: string;
  objective: string;
  hypothesis: string;
  baseline: string;
  metrics: string;
  acceptance: string;
  results: string;
  task_id: string | null;
  share_with_agents: boolean;
};

const empty = (repo: string): RecordDraft => ({
  repo,
  kind: "goal",
  status: "open",
  title: "",
  objective: "",
  hypothesis: "",
  baseline: "",
  metrics: "",
  acceptance: "",
  results: "",
  task_id: null,
  share_with_agents: false,
});
const designFields = {
  hypothesis: "Hypothesis",
  baseline: "Baseline",
  metrics: "Metrics",
  acceptance: "Acceptance criteria",
  results: "Results and decision rationale",
} as const;

export function WorkspaceResearch({
  token,
  repositories,
  open,
}: {
  token: string;
  repositories: string[];
  open: (id: string) => void;
}) {
  const [records, setRecords] = useState<RecordDraft[]>([]);
  const [draft, setDraft] = useState(() => empty(repositories[0] ?? ""));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    api<RecordDraft[]>(token, "/api/workspace/records").then(
      (rows) => {
        if (active) setRecords(rows);
      },
      (failure: unknown) => {
        if (active) setError(String(failure));
      },
    );
    return () => {
      active = false;
    };
  }, [token]);

  return (
    <section aria-label="Goals and experiments" className="card">
      <h2>Goals and experiments</h2>
      {error && <p role="alert">{error}</p>}
      <ul>
        {records.map((record) => (
          <li key={record.id}>
            <Button disabled={saving} onClick={() => setDraft(record)}>
              {record.title}
            </Button>
            <small>
              {record.repo} · {record.kind} · {record.status}
            </small>
          </li>
        ))}
      </ul>
      {draft.id && (
        <Button
          disabled={saving}
          onClick={() => setDraft(empty(repositories[0] ?? ""))}
        >
          New record
        </Button>
      )}
      <form
        className="research-form"
        onSubmit={async (event) => {
          event.preventDefault();
          setSaving(true);
          setError("");
          try {
            const saved = await api<RecordDraft>(
              token,
              "/api/workspace/records",
              draft,
            );
            setRecords((rows) => [
              saved,
              ...rows.filter((row) => row.id !== saved.id),
            ]);
            setDraft(saved);
          } catch (failure) {
            setError(String(failure));
          } finally {
            setSaving(false);
          }
        }}
      >
        <fieldset disabled={saving}>
          <label>
            Repository{" "}
            <select
              required
              value={draft.repo}
              disabled={!!draft.id}
              onChange={(event) =>
                setDraft({ ...draft, repo: event.target.value })
              }
            >
              <option value="">Choose repository</option>
              {repositories.map((repo) => (
                <option key={repo}>{repo}</option>
              ))}
            </select>
          </label>
          <label>
            Record type{" "}
            <select
              value={draft.kind}
              disabled={!!draft.id}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  kind: event.target.value,
                  share_with_agents: false,
                })
              }
            >
              <option value="goal">Goal</option>
              <option value="experiment">Experiment</option>
            </select>
          </label>
          <label>
            Title{" "}
            <input
              required
              maxLength={160}
              value={draft.title}
              onChange={(event) =>
                setDraft({ ...draft, title: event.target.value })
              }
            />
          </label>
          <label>
            Objective{" "}
            <textarea
              required
              maxLength={2400}
              value={draft.objective}
              onChange={(event) =>
                setDraft({ ...draft, objective: event.target.value })
              }
            />
          </label>
          {draft.kind === "experiment" &&
            Object.entries(designFields).map(([key, label]) => {
              const field = key as keyof typeof designFields;
              return (
                <label key={field}>
                  {label}
                  <textarea
                    required={field !== "results"}
                    maxLength={2400}
                    value={draft[field]}
                    onChange={(event) =>
                      setDraft({ ...draft, [field]: event.target.value })
                    }
                  />
                </label>
              );
            })}
          <label>
            Evidence task ID{" "}
            <input
              value={draft.task_id ?? ""}
              onChange={(event) =>
                setDraft({ ...draft, task_id: event.target.value || null })
              }
            />
          </label>
          {draft.id && draft.task_id && (
            <Button
              onClick={() => {
                if (draft.task_id) open(draft.task_id);
              }}
            >
              Open evidence task
            </Button>
          )}
          {draft.kind === "goal" && (
            <label className="research-sharing">
              <input
                type="checkbox"
                checked={draft.share_with_agents ?? false}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    share_with_agents: event.target.checked,
                  })
                }
              />
              Allow selected agents and their providers to see this goal
            </label>
          )}
          <label>
            Status{" "}
            <select
              value={draft.status}
              onChange={(event) =>
                setDraft({ ...draft, status: event.target.value })
              }
            >
              {["open", "running", "complete", "rejected"].map((status) => (
                <option key={status}>{status}</option>
              ))}
            </select>
          </label>
          <Button type="submit" variant="primary" disabled={saving}>
            {saving ? "Saving…" : "Save record"}
          </Button>
        </fieldset>
      </form>
    </section>
  );
}

type FixProposal = {
  task_id: string;
  revision: number;
  repo: string;
  title: string;
  changed_files: string[];
};

export function FixProposals({
  token,
  open,
}: {
  token: string;
  open: (id: string) => void;
}) {
  const [items, setItems] = useState<FixProposal[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    api<FixProposal[]>(token, "/api/memory/proposals").then(
      (rows) => {
        if (active) setItems(rows);
      },
      (failure: unknown) => {
        if (active) setError(String(failure));
      },
    );
    return () => {
      active = false;
    };
  }, [token]);
  if (error)
    return <p role="status">Could not load lesson proposals. {error}</p>;
  if (!items.length) return null;
  return (
    <section aria-label="Verified fix proposals" className="card">
      <h2>Lessons to review</h2>
      <ul>
        {items.map((item) => (
          <li key={item.task_id}>
            <Button onClick={() => open(item.task_id)}>{item.title}</Button>
            <small>
              {item.repo} · {item.changed_files.join(", ")}
            </small>
          </li>
        ))}
      </ul>
    </section>
  );
}
