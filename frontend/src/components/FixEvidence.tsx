import { Badge, Icon } from "./System";
import { Button } from "../vendor/Button";

export interface SavedFix {
  task_id: string;
  revision: number;
  repo: string;
  scope: "project" | "global";
  share_frontier: boolean;
  symptom: string;
  cause: string;
  fix: string;
  check: string;
}
export function FixEvidence({
  fix,
  open,
}: {
  fix: SavedFix;
  open: (id: string) => void;
}) {
  return (
    <article className="record-row saved-fix">
      <div className="evidence-kicker">
        <span>
          <Icon name="repo" size={13} />
          {fix.repo}
        </span>
        <span>Saved from revision {fix.revision}</span>
      </div>
      <h2>{fix.symptom}</h2>
      <p>{fix.fix}</p>
      <div className="evidence-scope">
        <Badge>
          {fix.scope === "global" ? "All projects" : "This project"}
        </Badge>
        <span>
          {fix.share_frontier ? "Remote model sharing allowed" : "Local only"}
        </span>
      </div>
      <details>
        <summary>Cause and verification</summary>
        <dl className="lesson-facts">
          <div>
            <dt>Root cause</dt>
            <dd>{fix.cause}</dd>
          </div>
          <div>
            <dt>Saved verification check</dt>
            <dd>{fix.check}</dd>
          </div>
        </dl>
      </details>
      <Button variant="outline" onClick={() => open(fix.task_id)}>
        Open source task
      </Button>
    </article>
  );
}
