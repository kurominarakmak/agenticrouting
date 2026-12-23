import type { PatchFootprint } from "../reviewEvidence";
import { Button } from "../vendor/Button";
import { Icon } from "./System";

interface Props {
  stats: PatchFootprint;
  exitCode: number;
  revision: number;
  expanded: boolean;
  previewId: string;
  review: () => void;
}
/** Readable, real evidence comes before consent. This preview never invokes a task action. */
export function ChangeSummary({
  stats,
  exitCode,
  revision,
  expanded,
  previewId,
  review,
}: Props) {
  const footprint = [
    stats.files !== null
      ? `${stats.files} ${stats.files === 1 ? "file" : "files"}`
      : null,
    stats.added !== null && stats.removed !== null
      ? `+${stats.added} / −${stats.removed} lines`
      : "Line count not available",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div
      role="group"
      aria-label="Verified change summary"
      className="artifact-preview verified-preview"
    >
      <p className="receipt-result" data-passed={exitCode === 0}>
        <Icon name={exitCode === 0 ? "check" : "alert"} size={15} />
        Independent tests {exitCode === 0 ? "passed" : "failed"} (exit code{" "}
        {exitCode}).
      </p>
      <div className="footprint">
        <strong>{footprint}</strong>
        <small>Verified revision {revision}</small>
      </div>
      <Button
        variant="outline"
        aria-expanded={expanded}
        aria-controls={previewId}
        onClick={review}
      >
        Review patch<span aria-hidden="true">{expanded ? " ▴" : " ▾"}</span>
      </Button>
    </div>
  );
}
