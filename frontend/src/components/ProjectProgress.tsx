import { type Task } from "../api";
import { Button } from "../vendor/Button";
import { Badge, Icon, statusLabel, taskTone } from "./System";
import type { WikiPatch } from "../features/ProjectWiki";

function checkpoint(task: Task) {
  switch (task.status) {
    case "review":
      return "Stopped at patch review · owner approval pending";
    case "awaiting_approval":
      return "Waiting for approval to start";
    case "waiting_dependency":
      return "Queued until the upstream patch is verified";
    case "done":
      return "Completed";
    case "cancelled":
    case "paused":
    case "blocked":
    case "failed":
      return task.error || statusLabel(task.status);
    case "verifying":
      return "Running independent tests";
    case "planning":
      return "Planning changes";
    case "running":
      return task.activity || "Working in the isolated repository";
    default:
      return task.activity || statusLabel(task.status);
  }
}

function handoff(
  dependency: NonNullable<NonNullable<Task["project_progress"]>["dependency"]>,
) {
  const { repo, revision } = dependency;
  switch (dependency.state) {
    case "available":
      return `Verified patch available from ${repo}`;
    case "tested":
      return `Tested against ${repo} · revision ${revision}`;
    case "blocked":
      return `Waiting on ${repo} · upstream work is blocked`;
    case "changed":
      return `Upstream ${repo} changed since the recorded handoff`;
    default:
      return `Waiting for a verified patch from ${repo}`;
  }
}

export function ProjectProgress({
  tasks,
  open,
  openPatch,
}: {
  tasks: Task[];
  open: (id: string) => void;
  openPatch: (patch: WikiPatch) => void;
}) {
  return (
    <section className="project-progress" aria-label="Repository progress">
      <h3>Repository progress</h3>
      <ul className="project-progress-list">
        {tasks.map((task) => {
          const progress = task.project_progress;
          const verification = progress?.verification;
          const patch =
            task.status === "review" &&
            task.delivery?.revision === task.revision &&
            task.delivery.patch_available
              ? {
                  taskId: task.id,
                  revision: task.revision,
                  sha256: task.delivery.patch_sha256,
                }
              : null;
          return (
            <li key={task.id} className="project-progress-row">
              <div className="project-progress-heading">
                <strong>
                  <Icon name="repo" size={14} /> {task.repo}
                </strong>
                <Badge tone={taskTone(task)}>{statusLabel(task.status)}</Badge>
              </div>
              {progress?.dependency && (
                <p className="project-handoff">
                  {handoff(progress.dependency)}
                </p>
              )}
              {(task.status !== "waiting_dependency" ||
                !progress?.dependency) && <p>{checkpoint(task)}</p>}
              <p className="subtle">
                Independent tests ·{" "}
                {verification
                  ? `${verification.exit_code === 0 ? "Passed" : "Failed"} (exit code ${verification.exit_code})`
                  : task.status === "verifying"
                    ? "Running"
                    : "No result yet"}
              </p>
              <Button
                variant="outline"
                data-task-id={task.id}
                onClick={() => (patch ? openPatch(patch) : open(task.id))}
              >
                {patch ? "Review" : "Open"} {task.repo}{" "}
                {patch ? "patch" : "task"}
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
