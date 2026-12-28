import { useEffect, useState } from "react";
import { api } from "../api";
import { ResourceBoundary } from "../components/ResourceBoundary";
import { Badge, EmptyState, statusLabel } from "../components/System";
import { Button } from "../vendor/Button";

export type WikiPatch = { taskId: string; revision: number; sha256: string };

type Run = {
  task_id: string;
  title: string;
  revision: number;
  execution: number;
  status: string;
  approval: string | null;
  review_status: string | null;
  review_approval: string | null;
  commit: string | null;
  harness: string | null;
  model: string | null;
  changed_files: string[];
  verifier_attempts: { iteration: number; exit_code: number }[];
  recalled_lessons: string[];
  observed_tool_completions: number;
  observed_tools?: Record<string, number> | null;
  observed_native_turns?: {
    started: number;
    completed: number;
    failed: number;
  } | null;
  chat_context?: {
    verbatim_messages?: number;
    compacted_messages?: number;
    fix_recall_enabled?: boolean;
  } | null;
  patch: { sha256: string } | null;
  revision_exit_code: number | null;
};

type RunPage = { runs: Run[]; has_more: boolean; unavailable: number };

function RunCard({
  run,
  open,
  openPatch,
}: {
  run: Run;
  open: (id: string) => void;
  openPatch: (patch: WikiPatch) => void;
}) {
  const approval = run.review_approval ?? run.approval;
  const patch = run.patch;
  const review =
    approval === "graph-approved"
      ? "Approved by owner"
      : run.review_status === "review"
        ? "Owner approval pending"
        : "No patch approval recorded";
  return (
    <article className="record-row project-wiki-run">
      <div className="record-heading">
        <h3>{run.title}</h3>
        <Badge>{statusLabel(run.status)}</Badge>
      </div>
      <p className="subtle">
        Revision {run.revision} · Run {run.execution}
        {run.harness && ` · ${run.harness}`}
        {run.model && ` · ${run.model}`}
      </p>
      <dl className="lesson-facts">
        <div>
          <dt>Changed files</dt>
          <dd>{run.changed_files.join(", ") || "None recorded"}</dd>
        </div>
        <div>
          <dt>Independent tests</dt>
          <dd>
            {run.verifier_attempts.length ? (
              <ul>
                {run.verifier_attempts.map(
                  ({ iteration, exit_code }, index) => (
                    <li key={index}>
                      Attempt {iteration} ·{" "}
                      {exit_code === 0 ? "Passed" : "Failed"} (exit code{" "}
                      {exit_code})
                    </li>
                  ),
                )}
              </ul>
            ) : run.revision_exit_code !== null ? (
              `Revision verifier ${run.revision_exit_code === 0 ? "passed" : "failed"} (exit code ${run.revision_exit_code})`
            ) : (
              "No verifier run recorded for this execution"
            )}
          </dd>
        </div>
        <div>
          <dt>Patch review</dt>
          <dd>{review}</dd>
        </div>
        {run.commit && (
          <div>
            <dt>Local commit</dt>
            <dd>
              <code>{run.commit}</code>
            </dd>
          </div>
        )}
      </dl>
      {(run.recalled_lessons.length > 0 ||
        run.observed_tool_completions > 0 ||
        run.observed_native_turns ||
        run.chat_context) && (
        <details>
          <summary>Additional evidence</summary>
          {run.chat_context?.verbatim_messages != null && (
            <p>
              Chat context · {run.chat_context.verbatim_messages} prior messages
              delivered
              {run.chat_context.compacted_messages
                ? ` · ${run.chat_context.compacted_messages} compacted`
                : ""}
            </p>
          )}
          {run.chat_context?.fix_recall_enabled != null && (
            <p>
              Verified fix recall ·{" "}
              {run.chat_context.fix_recall_enabled ? "on" : "off"}
            </p>
          )}
          {run.observed_native_turns && (
            <p>
              Harness turns · {run.observed_native_turns.completed} completed ·{" "}
              {run.observed_native_turns.failed} failed
            </p>
          )}
          {run.observed_tools && Object.keys(run.observed_tools).length > 0 && (
            <p>
              Tool requests ·{" "}
              {Object.entries(run.observed_tools)
                .map(([name, count]) => `${name} ${count}`)
                .join(", ")}
            </p>
          )}
          {run.observed_tool_completions > 0 && (
            <p>{run.observed_tool_completions} tool completions observed</p>
          )}
          {run.recalled_lessons.map((entry, index) => (
            <p key={index}>{entry}</p>
          ))}
        </details>
      )}
      <div className="toolbar">
        {patch && (
          <Button
            variant="outline"
            onClick={() =>
              openPatch({
                taskId: run.task_id,
                revision: run.revision,
                sha256: patch.sha256,
              })
            }
          >
            Open patch
          </Button>
        )}
        <Button variant="ghost" onClick={() => open(run.task_id)}>
          Open task
        </Button>
      </div>
    </article>
  );
}

function RepositoryRuns({
  repo,
  token,
  open,
  openPatch,
}: {
  repo: string;
  token: string;
  open: (id: string) => void;
  openPatch: (patch: WikiPatch) => void;
}) {
  const [offset, setOffset] = useState(0);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{
    offset: number;
    retry: number;
    data?: RunPage;
    error?: string;
  }>();
  const current =
    result?.offset === offset && result.retry === retry ? result : undefined;
  useEffect(() => {
    let active = true;
    const query = new URLSearchParams({ repo, offset: String(offset) });
    api<RunPage>(token, "/api/knowledge/project-wiki?" + query).then(
      (data) => {
        if (active) setResult({ offset, retry, data });
      },
      (error: unknown) => {
        if (active) setResult({ offset, retry, error: String(error) });
      },
    );
    return () => {
      active = false;
    };
  }, [repo, token, offset, retry]);
  const data = current?.data;
  return (
    <ResourceBoundary
      loading={!current}
      error={current?.error}
      waiting="Loading repository wiki…"
      empty={offset === 0 && !data?.runs.length && !data?.unavailable}
      none={
        <EmptyState
          icon="repo"
          title="No work has been recorded for this repository."
        />
      }
      retry={() => setRetry((n) => n + 1)}
    >
      <Button variant="outline" onClick={() => setRetry((n) => n + 1)}>
        Refresh wiki
      </Button>
      {Boolean(data?.unavailable) && (
        <p role="status">Some wiki evidence could not be read.</p>
      )}
      {data?.runs.map((run) => (
        <RunCard
          key={`${run.task_id}:${run.revision}:${run.execution}`}
          run={run}
          open={open}
          openPatch={openPatch}
        />
      ))}
      {(offset > 0 || data?.has_more) && (
        <nav className="toolbar" aria-label="Wiki pages">
          <Button
            variant="outline"
            disabled={!offset}
            onClick={() => setOffset((n) => n - 25)}
          >
            Newer runs
          </Button>
          <Button
            variant="outline"
            disabled={!data?.has_more}
            onClick={() => setOffset((n) => n + 25)}
          >
            Older runs
          </Button>
        </nav>
      )}
    </ResourceBoundary>
  );
}

export function ProjectWiki({
  repos,
  token,
  open,
  openPatch,
}: {
  repos: string[];
  token: string;
  open: (id: string) => void;
  openPatch: (patch: WikiPatch) => void;
}) {
  const [selected, setSelected] = useState("");
  const repo = repos.includes(selected) ? selected : repos[0];
  if (!repo)
    return <EmptyState icon="repo" title="No repositories configured." />;
  return (
    <section
      className="surface-panel project-wiki"
      aria-label="Repository wiki"
    >
      <div className="toolbar">
        <label htmlFor="wiki-repo">Repository</label>
        <select
          id="wiki-repo"
          value={repo}
          onChange={(e) => setSelected(e.target.value)}
        >
          {repos.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </div>
      <RepositoryRuns
        key={repo + ":" + token}
        repo={repo}
        token={token}
        open={open}
        openPatch={openPatch}
      />
    </section>
  );
}
