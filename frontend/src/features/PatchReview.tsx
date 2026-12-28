import { useState, useEffect, useRef, useId, useMemo } from "react";
import { api, type Task, type PreparedDelivery } from "../api";
import { ChangeSummary } from "../components/ChangeSummary";
import { patchFootprint, deliveryMode, deliveryNotes } from "../reviewEvidence";
import { Button } from "../vendor/Button";
import { Structured } from "../renderers";
export function PatchReview({
  task,
  delivery,
  startWithPatch = false,
  token,
  openArtifact,
  reload,
  takeEvidenceFocus,
  act,
}: {
  task: Task;
  delivery: PreparedDelivery;
  startWithPatch?: boolean;
  token: string;
  openArtifact: (path: string) => void;
  reload: () => Promise<boolean>;
  takeEvidenceFocus: () => boolean;
  act: (name: string, onConflict: () => void) => Promise<unknown>;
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
  const [conflict, setConflict] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const preview = useRef<HTMLElement>(null);
  const [expanded, setExpanded] = useState(startWithPatch);
  const previewId = useId();
  const recovery = useRef<HTMLButtonElement>(null),
    summary = useRef<HTMLDivElement>(null);
  const focusSummary = useRef(false);
  useEffect(() => {
    if (conflict) recovery.current?.focus();
  }, [conflict]);
  useEffect(() => {
    if (!evidence) return;
    const requested = takeEvidenceFocus();
    if (requested || focusSummary.current) {
      focusSummary.current = false;
      summary.current?.focus();
    }
  }, [evidence, takeEvidenceFocus]);
  const count = delivery.changed_files?.length;
  // The receipt and patch identity are stable across polling; do not rescan a large diff every tick.
  const footprint = useMemo(
    () =>
      evidence ? patchFootprint(evidence.patch, delivery.changed_files) : null,
    [evidence?.patch, count],
  );
  const lines = evidence?.patch.split(/\r?\n/, 3);
  useEffect(() => {
    if (conflict || !delivery.patch_available || !receiptPath) return;
    setEvidence(undefined);
    setLoadError("");
    let current = true;
    const read = (path: string, expected?: string) => {
      const query = new URLSearchParams({ path });
      if (expected) query.set("expected_sha256", expected);
      return api<string>(token, "/api/artifact?" + query.toString());
    };
    Promise.all([
      read(delivery.patch_path, delivery.patch_sha256),
      read(receiptPath),
    ])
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
        if (current) setLoadError(e instanceof Error ? e.message : String(e));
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
    delivery.patch_sha256,
    conflict,
    attempt,
  ]);

  const awaitingReview =
    task.status === "review" && task.route.task_kind !== "pr-review";
  const ready = Boolean(
    !conflict &&
    delivery.patch_available &&
    receiptPath &&
    evidence?.exitCode === 0,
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
      await act(name, () => {
        setConflict(true);
        setEvidence(undefined);
        setExpanded(false);
        setLoadError("");
      });
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="card delivery" aria-label="Prepared pull request">
      <div className="review-heading">
        <h2>Changes to review</h2>
      </div>
      {evidence && footprint && (
        <ChangeSummary
          summaryRef={summary}
          stats={footprint}
          exitCode={evidence.exitCode}
          revision={task.revision}
          expanded={expanded}
          previewId={previewId}
          review={() => {
            setExpanded(!expanded);
            if (!expanded)
              requestAnimationFrame(() => preview.current?.focus());
          }}
        />
      )}
      {conflict ? (
        <div role="status" className="review-conflict">
          <p>
            These changes are no longer current. Review the latest evidence
            before deciding. No action was applied.
          </p>
          <Button
            variant="outline"
            ref={recovery}
            disabled={refreshing}
            onClick={async () => {
              setRefreshing(true);
              try {
                if (await reload()) {
                  focusSummary.current = true;
                  setAttempt((n) => n + 1);
                  setConflict(false);
                }
              } finally {
                setRefreshing(false);
              }
            }}
          >
            {refreshing ? "Refreshing review…" : "Refresh current review"}
          </Button>
        </div>
      ) : loadError ? (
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
      ) : (
        !evidence && (
          <p role="status">
            {delivery.patch_available && receiptPath
              ? "Loading patch and test results…"
              : "Patch or test results are unavailable."}
          </p>
        )
      )}
      <div className="review-next">
        <h3>{awaitingReview ? "Owner review" : "Delivery"}</h3>
        <p className="delivery-policy-note">
          {
            deliveryNotes[
              deliveryMode(delivery.policy, Boolean(delivery.publish_allowed))
            ]
          }
        </p>
        {delivery.pr_url ? (
          <p>
            <a href={delivery.pr_url} target="_blank" rel="noreferrer">
              Open confirmed pull request
            </a>
          </p>
        ) : null}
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
        <p className="delivery-status-readback">Status: {delivery.status}</p>
      </div>
      {evidence && (
        <>
          {evidence.log && (
            <details>
              <summary>Test output</summary>
              <pre>{evidence.log}</pre>
            </details>
          )}
          <div className="toolbar">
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
