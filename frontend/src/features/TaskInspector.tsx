import { useState, useRef, useEffect } from "react";
import { type Task, api } from "../api";
import {
  Badge,
  Icon,
  Modal,
  statusLabel,
  taskTone,
  TaskCard,
} from "../components/System";
import { Json, Structured } from "../renderers";
import { Button } from "../vendor/Button";
import { EventTimeline } from "../EventTimeline";
import { PatchReview } from "./PatchReview";
import { FailureEvidence, listedReceipt } from "./FailureEvidence";
import { VerifiedFixForm } from "./VerifiedFixForm";
const taskActions: Record<string, string> = {
  approve: "Approve execution",
  accept_review: "Accept verified changes",
  retry: "Retry task",
  resume: "Resume task",
  pause: "Pause task",
  cancel: "Cancel task",
};

export function TaskInspector({
  task,
  startWithPatch,
  related,
  token,
  error,
  action,
  reloadReview,
  takeEvidenceFocus,
  open,
  onConversation,
  close,
}: {
  task: Task;
  startWithPatch?: boolean;
  related: Task[];
  token: string;
  error: string;
  action: (
    path: string,
    data: unknown,
    onConflict?: () => void,
  ) => Promise<unknown>;
  reloadReview: () => Promise<boolean>;
  takeEvidenceFocus: () => boolean;
  open: (id: string) => void;
  onConversation: () => void;
  close: () => void;
}) {
  const [artifact, setArtifact] = useState<{
      path: string;
      text: string;
    } | null>(null),
    [reading, setReading] = useState(false),
    [readError, setReadError] = useState("");
  const [runDetailsOpen, setRunDetailsOpen] = useState(false);
  const seq = useRef(0),
    artifactOutput = useRef<HTMLElement>(null);
  useEffect(
    () => () => {
      seq.current++;
    },
    [task.id, task.revision, token],
  );
  useEffect(() => {
    if (artifact) artifactOutput.current?.focus();
  }, [artifact]);
  async function openArtifact(path: string) {
    const n = ++seq.current;
    setArtifact(null);
    setReadError("");
    setReading(true);
    try {
      const text = await api<string>(
        token,
        "/api/artifact?path=" + encodeURIComponent(path),
      );
      if (n === seq.current) setArtifact({ path, text });
    } catch (e) {
      if (n === seq.current)
        setReadError(
          "Could not read this artifact. " +
            (e instanceof Error
              ? e.message
              : "Check the current task and try again."),
        );
    } finally {
      if (n === seq.current) setReading(false);
    }
  }
  const stopped = task.status === "failed" || task.status === "blocked";
  const failureReceipt = stopped ? listedReceipt(task) : undefined;
  const missingPreparedEvidence =
    task.status === "review" &&
    (task.route.task_kind === "coding" ||
      ["single", "team"].includes(task.route.workflow)) &&
    task.delivery?.revision !== task.revision;
  return (
    <Modal
      title="Task inspector"
      error={readError || error}
      close={close}
      kind="task-dialog"
    >
      <div className="inspector-heading">
        <span className="eyebrow">
          <Icon name="tasks" size={13} />
          Task overview
        </span>
        <h1>{task.title}</h1>
        <div className="task-meta">
          <Badge tone={taskTone(task)}>{statusLabel(task.status)}</Badge>
          <span className="task-revision">Revision {task.revision}</span>
          {task.repo && (
            <span className="task-repo">
              <Icon name="repo" size={13} />
              Repository · {task.repo}
            </span>
          )}
        </div>
        {task.activity &&
          (!stopped || task.activity.trim() !== task.error?.trim()) && (
            <p>
              <span className="subtle">Last task update: </span>
              {task.activity}
            </p>
          )}
      </div>
      {task.route.upstream_repo && (
        <p>Upstream repository · {task.route.upstream_repo}</p>
      )}
      {task.delivery?.revision === task.revision && (
        <PatchReview
          key={[
            task.id,
            task.revision,
            task.delivery.patch_sha256,
            task.delivery.patch_path,
            task.delivery.patch_available,
            task.artifacts.find((p) =>
              p.endsWith("/receipt-" + task.revision + ".json"),
            ),
          ].join(":")}
          task={task}
          delivery={task.delivery}
          startWithPatch={startWithPatch}
          token={token}
          openArtifact={openArtifact}
          reload={reloadReview}
          takeEvidenceFocus={takeEvidenceFocus}
          act={(name, onConflict) =>
            action(
              "/api/task/action",
              {
                task_id: task.id,
                conversation: task.conversation,
                action: name,
                expected_revision: task.revision,
                expected_patch_sha256: task.delivery!.patch_sha256,
              },
              onConflict,
            )
          }
        />
      )}
      {missingPreparedEvidence && (
        <section className="card" aria-label="Current review evidence">
          <h2>Owner review</h2>
          <p role="status">
            Prepared changes are unavailable for this revision. Refresh to check
            for current evidence.
          </p>
          <Button variant="outline" onClick={() => void reloadReview()}>
            Refresh current review
          </Button>
          <Button variant="primary" disabled>
            Accept verified changes
          </Button>
        </section>
      )}
      {stopped && (
        <FailureEvidence
          key={[task.id, task.revision, failureReceipt].join(":")}
          task={task}
          token={token}
          receiptPath={failureReceipt}
          openOutput={openArtifact}
        />
      )}
      {reading && <p role="status">Reading artifact…</p>}
      {artifact && (
        <section
          ref={artifactOutput}
          tabIndex={-1}
          className="artifact-preview"
          aria-label="Run artifact"
        >
          <h2>{artifact.path.split("/").at(-1)}</h2>
          <Structured
            value={{
              type: artifact.path.endsWith(".patch") ? "diff" : "terminal",
              text: artifact.text,
            }}
          />
        </section>
      )}
      {task.route.task_kind === "pr-review" && (
        <section className="card">
          <h2>Pull request review status</h2>
          <p>Only GitHub state is read. Syntropic cannot merge or deploy.</p>
          <Button
            onClick={() =>
              action("/api/task/action", {
                task_id: task.id,
                conversation: task.conversation,
                action: "refresh_pr",
              })
            }
          >
            Refresh GitHub status
          </Button>
        </section>
      )}
      {task.error && !stopped && <p role="alert">{task.error}</p>}
      <div className="toolbar">
        <Button onClick={onConversation}>
          {task.status === "triage"
            ? "Revise in conversation"
            : "Open conversation"}
        </Button>
        {[
          ...(task.approval === "pending" ? ["approve"] : []),
          ...(task.status === "review" &&
          task.route.task_kind !== "pr-review" &&
          !missingPreparedEvidence &&
          task.delivery?.revision !== task.revision
            ? ["accept_review"]
            : []),
          ...(["blocked", "failed", "cancelled"].includes(task.status)
            ? ["retry"]
            : []),
          ...(task.status === "paused" ? ["resume"] : []),
          ...([
            "running",
            "planning",
            "verifying",
            "ready",
            "waiting_dependency",
          ].includes(task.status)
            ? ["pause"]
            : []),
          ...(!["done", "archived", "cancelled"].includes(task.status)
            ? ["cancel"]
            : []),
        ].map((a) => (
          <Button
            key={a}
            onClick={() => {
              if (
                a === "cancel" &&
                !window.confirm(
                  "Cancel this task? The worker will stop and keep the worktree.",
                )
              )
                return;
              void action("/api/task/action", {
                task_id: task.id,
                conversation: task.conversation,
                action: a,
                ...(a === "accept_review"
                  ? { expected_revision: task.revision }
                  : {}),
              });
            }}
          >
            {taskActions[a]}
          </Button>
        ))}
      </div>
      {task.status === "done" &&
        task.route.task_kind === "coding" &&
        task.artifacts.some((path) =>
          path.endsWith("/receipt-" + task.revision + ".json"),
        ) && (
          <VerifiedFixForm
            key={task.id + ":" + task.revision}
            task={task}
            save={(data) => action("/api/memory/verified-fix", data)}
          />
        )}
      {related.length > 0 && (
        <section>
          <h2>Related tasks</h2>
          {related.map((t) => (
            <TaskCard key={t.id} task={t} onOpen={open} />
          ))}
        </section>
      )}
      <details
        className="run-details"
        onToggle={(e) => setRunDetailsOpen(e.currentTarget.open)}
      >
        <summary>Run details</summary>
        <p>
          {task.route.runtime} · revision {task.revision} · attempts{" "}
          {task.attempts}
        </p>
        <small>Recorded state: {task.status}</small>
        {task.graph_node && <p>Workflow node: {task.graph_node}</p>}
        <p className="subtle">
          Route source: {task.route.decision_source || "recorded on task"}
          {task.route.selection_reason
            ? ` · ${task.route.selection_reason}`
            : ""}
        </p>
        {task.route.supervisor_decision && (
          <Json
            value={task.route.supervisor_decision}
            label="Validated Supervisor proposal"
          />
        )}
        <Json
          value={{ route: task.route, plan: task.plan }}
          label="Routing and plan"
        />
        {task.artifacts.length > 0 && (
          <details>
            <summary>
              Artifacts, logs &amp; diffs ({task.artifacts.length})
            </summary>
            <ul className="artifact-list">
              {task.artifacts.map((path) => (
                <li key={path}>
                  <Button onClick={() => openArtifact(path)}>
                    {path.split("/").at(-1)}
                  </Button>
                </li>
              ))}
            </ul>
          </details>
        )}
        <Json value={task.runs} label="Execution and verification receipts" />
        {runDetailsOpen && (
          <EventTimeline
            task={task.id}
            revision={task.revision}
            token={token}
          />
        )}
        {task.comments.length > 0 && (
          <details>
            <summary>Revision history</summary>
            {task.comments
              .slice(-30)
              .reverse()
              .map((c, i) => (
                <article className="card" key={i}>
                  <small>
                    {new Date(c.created_at * 1000).toLocaleString()} ·{" "}
                    {c.author}
                  </small>
                  <p>{c.body}</p>
                </article>
              ))}
          </details>
        )}
      </details>
    </Modal>
  );
}
