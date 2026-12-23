import { useState, useEffect, useRef, useId } from "react";
import { api, type Task, type PreparedDelivery } from "../api";
import { Badge } from "../components/System";
import { Button } from "../vendor/Button";
import { Structured } from "../renderers";
export function PatchReview({
  task,
  delivery,
  token,
  openArtifact,
  act,
}: {
  task: Task;
  delivery: PreparedDelivery;
  token: string;
  openArtifact: (path: string) => void;
  act: (name: string) => Promise<unknown>;
}) {
  const receiptPath = task.artifacts.find((path) =>
    path.endsWith(`/receipt-${task.revision}.json`),
  );
  const [evidence, setEvidence] = useState<{
    patch: string;
    exitCode: number;
    log?: string;
  }>();
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState(false);
  const preview = useRef<HTMLElement>(null);
  const [expanded, setExpanded] = useState(false);
  const previewId = useId();
  const lines = evidence?.patch.split(/\r?\n/);
  const files = lines?.filter((line) => line.startsWith("diff --git ")).length;
  const added = lines?.filter(
    (line) => line.startsWith("+") && !line.startsWith("+++"),
  ).length;
  const removed = lines?.filter(
    (line) => line.startsWith("-") && !line.startsWith("---"),
  ).length;
  useEffect(() => {
    if (!delivery.patch_available || !receiptPath) return;
    setEvidence(undefined);
    setLoadError("");
    let current = true;
    const read = (path: string) =>
      api<string>(token, "/api/artifact?path=" + encodeURIComponent(path));
    Promise.all([read(delivery.patch_path), read(receiptPath)])
      .then(async ([patch, rawReceipt]) => {
        const receipt: {
          revision?: number;
          exit_code?: number;
          verification_log?: string;
        } = JSON.parse(rawReceipt);
        if (
          receipt.revision !== task.revision ||
          typeof receipt.exit_code !== "number"
        ) {
          throw Error("Test results are unavailable for this revision.");
        }
        const log = receipt.verification_log
          ? await read(receipt.verification_log).catch(() => undefined)
          : undefined;
        if (current) setEvidence({ patch, exitCode: receipt.exit_code, log });
      })
      .catch((e) => {
        if (current) setLoadError(String(e));
      });
    return () => {
      current = false;
    };
  }, [
    token,
    delivery.patch_path,
    delivery.patch_available,
    receiptPath,
    task.revision,
    attempt,
  ]);

  const awaitingReview =
    task.status === "review" && task.route.task_kind !== "pr-review";
  const ready = Boolean(
    delivery.patch_available && receiptPath && evidence?.exitCode === 0,
  );
  const deliver = delivery.commit_sha
    ? delivery.pushed_at
      ? { action: "create_pr", label: "Approve PR creation" }
      : { action: "push_prepared", label: "Approve push" }
    : { action: "commit_prepared", label: "Approve local commit" };
  async function approve(name: string) {
    if (pending) return;
    setPending(true);
    try {
      await act(name);
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="card delivery" aria-label="Prepared pull request">
      <div className="review-heading">
        <h2>Changes to review</h2>
        {awaitingReview && <Badge tone="attention">Owner review</Badge>}
        <Badge tone={ready ? "ready" : "neutral"}>
          {ready ? "Tests passed" : evidence ? "Tests failed" : "Verification"}
        </Badge>
      </div>
      <div className="review-next">
        <h3>{awaitingReview ? "Owner review" : "Delivery"}</h3>
        <p>Status: {delivery.status.replaceAll("_", " ")}</p>
        {delivery.pr_url ? (
          <p>
            <a href={delivery.pr_url} target="_blank" rel="noreferrer">
              Open confirmed pull request
            </a>
          </p>
        ) : (
          !delivery.publish_allowed && <p>Publication is blocked.</p>
        )}
        {awaitingReview ? (
          <Button
            variant="primary"
            disabled={!ready || pending}
            onClick={() => void approve("accept_review")}
          >
            Accept verified changes
          </Button>
        ) : (
          task.status === "done" &&
          delivery.publish_allowed &&
          !delivery.pr_url && (
            <Button
              variant="outline"
              disabled={!ready || pending}
              onClick={() => void approve(deliver.action)}
            >
              {deliver.label}
            </Button>
          )
        )}
      </div>
      {loadError ? (
        <div>
          <p role="status">Could not load review evidence. {loadError}</p>
          <Button
            variant="outline"
            onClick={() => {
              setLoadError("");
              setAttempt((n) => n + 1);
            }}
          >
            Reload evidence
          </Button>
        </div>
      ) : evidence ? (
        <>
          <p>
            Independent tests {ready ? "passed" : "failed"} (exit code{" "}
            {evidence.exitCode}).
          </p>
          {evidence.log && (
            <details>
              <summary>Test output</summary>
              <pre>{evidence.log}</pre>
            </details>
          )}
          <div className="toolbar">
            <Button
              variant="outline"
              aria-expanded={expanded}
              aria-controls={previewId}
              onClick={() => {
                setExpanded(!expanded);
                if (!expanded)
                  requestAnimationFrame(() => preview.current?.focus());
              }}
            >
              Review patch
              <span aria-hidden="true">{expanded ? " ▴" : " ▾"}</span>
            </Button>
            {delivery.body_available && (
              <Button onClick={() => openArtifact(delivery.body_path)}>
                Read PR description
              </Button>
            )}
          </div>
          <section
            id={previewId}
            ref={preview}
            tabIndex={-1}
            className="artifact-preview patch-preview"
            aria-label="Artifact preview"
            data-expanded={expanded}
          >
            <h3>{delivery.patch_path.split("/").at(-1)}</h3>
            <small>
              {files ?? 0} {files === 1 ? "file" : "files"} · +{added ?? 0} / −
              {removed ?? 0} lines
            </small>
            <Structured
              value={{
                type: "diff",
                text: expanded
                  ? evidence.patch
                  : lines?.slice(0, 3).join("\n") || "",
              }}
            />
          </section>
        </>
      ) : (
        <p role="status">
          {delivery.patch_available && receiptPath
            ? "Loading patch and test results…"
            : "Patch or test results are unavailable."}
        </p>
      )}
      <details>
        <summary>Branch and patch details</summary>
        <p>
          Branch <code>{delivery.branch}</code> · revision {delivery.revision}
        </p>
        <p>
          Patch SHA-256 <code>{delivery.patch_sha256}</code>
        </p>
        {delivery.review_task_id && (
          <p>PR review task {delivery.review_task_id}</p>
        )}
      </details>
    </section>
  );
}
