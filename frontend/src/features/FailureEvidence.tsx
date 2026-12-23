import { useEffect, useRef, useState } from "react";
import { api, type Task } from "../api";
import { Icon } from "../components/System";
import { Button } from "../vendor/Button";

export function listedReceipt(
  task: Pick<Task, "artifacts" | "id" | "revision">,
) {
  const member = "artifacts/" + task.id + "/receipt-" + task.revision + ".json";
  return task.artifacts.includes(member) ? member : undefined;
}
function currentLog(task: Task, field: unknown): string | undefined {
  if (typeof field !== "string" || !task.artifacts.includes(field)) return;
  const prefix =
    "artifacts/" + task.id + "/verification-" + task.revision + "-";
  if (
    field.startsWith(prefix) &&
    !field.slice(prefix.length).includes("/") &&
    field.endsWith(".log")
  )
    return field;
}
type Evidence = { exit: number; output: unknown };
interface Props {
  task: Task;
  token: string;
  receiptPath?: string;
  openOutput: (path: string) => void;
}

/** Opening a failure must not retry a run or disclose logs. Read only current, listed evidence on demand. */
export function FailureEvidence({
  task,
  token,
  receiptPath,
  openOutput,
}: Props) {
  const [evidence, setEvidence] = useState<Evidence>(),
    [pending, setPending] = useState(false),
    [error, setError] = useState("");
  const reader = useRef<AbortController>(),
    summary = useRef<HTMLDivElement>(null);
  useEffect(() => () => reader.current?.abort(), []);
  useEffect(() => {
    if (evidence) summary.current?.focus();
  }, [evidence]);
  async function inspect() {
    if (!receiptPath || reader.current) return;
    const scope = new AbortController();
    reader.current = scope;
    setPending(true);
    setError("");
    try {
      const text = await api<string>(
        token,
        "/api/artifact?" + new URLSearchParams({ path: receiptPath }),
        undefined,
        scope.signal,
      );
      if (scope.signal.aborted) return;
      const rec = JSON.parse(text) as Record<string, unknown>;
      if (
        rec.revision !== task.revision ||
        typeof rec.exit_code !== "number" ||
        !Number.isSafeInteger(rec.exit_code)
      )
        throw Error("unavailable");
      setEvidence({ exit: rec.exit_code, output: rec.verification_log });
    } catch {
      if (!scope.signal.aborted)
        setError(
          "Verification evidence is unavailable for this revision. You can check again without retrying the task.",
        );
    } finally {
      if (!scope.signal.aborted) {
        setPending(false);
        reader.current = undefined;
      }
    }
  }
  const output = currentLog(task, evidence?.output);
  return (
    <section className="failure-evidence" aria-label="Verification evidence">
      <div className="record-heading">
        <Icon name="alert" size={16} />
        <h2>What stopped this task</h2>
      </div>
      {task.error && <p className="failure-reason">{task.error}</p>}
      {!receiptPath ? (
        <p className="subtle">
          No current verification evidence is available for this revision.
        </p>
      ) : evidence ? (
        <div
          ref={summary}
          tabIndex={-1}
          className="failure-result"
          aria-label={`Verification result for revision ${task.revision}`}
        >
          <strong>
            The independent check {evidence.exit === 0 ? "passed" : "failed"}{" "}
            (exit code: {evidence.exit}).
          </strong>
          <small>
            Revision {task.revision} · recorded by the independent check
          </small>
          {output ? (
            <Button
              variant="outline"
              icon={<Icon name="file" size={14} />}
              onClick={() => openOutput(output)}
            >
              Open verification output
            </Button>
          ) : (
            <p className="subtle">
              The verification output is unavailable for this revision.
            </p>
          )}
        </div>
      ) : (
        <>
          <Button
            variant="outline"
            icon={<Icon name="file" size={14} />}
            disabled={pending}
            onClick={() => void inspect()}
          >
            {pending
              ? "Reading verification evidence…"
              : error
                ? "Check verification evidence again"
                : "View verification evidence"}
          </Button>
          {error && (
            <p role="status" className="subtle">
              {error}
            </p>
          )}
        </>
      )}
    </section>
  );
}
