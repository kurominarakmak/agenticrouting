import type { CSSProperties } from "react";

const names: Record<string, string> = {
  xhigh: "Extra high",
  ultracode: "Ultracode",
};

export function effortName(level: string) {
  return names[level] ?? (level ? level[0].toUpperCase() + level.slice(1) : "Default");
}

export function EffortControl({ levels, value, hasDefault, fast, canFast, onChange, onFast }: {
  levels: string[];
  value: string;
  hasDefault: boolean;
  fast: boolean;
  canFast: boolean;
  onChange: (level: string) => void;
  onFast: (active: boolean) => void;
}) {
  const stops = hasDefault ? ["", ...levels] : levels;
  const position = Math.max(0, stops.indexOf(value));
  const percent = stops.length > 1 ? position / (stops.length - 1) * 100 : 0;
  const intense = ["max", "ultra", "ultracode"].includes(value);
  return (
    <div className="effort-control" role="group" aria-label="Reasoning and speed"
      data-intense={intense}>
      {levels.length > 0 && <div className="effort-heading">
        <span>Reasoning effort</span>
        <strong>{effortName(value)}</strong>
        <button type="button" className="effort-icon" aria-label="Reset reasoning effort"
            title="Reset to Medium or model default" onClick={() => onChange(levels.includes("medium") ? "medium" : "")}>↶</button>
      </div>}
      {levels.length > 0 && (
        <>
          <div className="effort-slider" style={{ "--effort-progress": `${percent}%` } as CSSProperties}>
            <div className="effort-track" aria-hidden="true"><i>{intense && <em key={value} />}</i></div>
            <input type="range" aria-label="Reasoning effort" aria-valuetext={effortName(value)}
              min={0} max={stops.length - 1} value={position} disabled={stops.length < 2}
              onChange={(event) => onChange(stops[Number(event.target.value)])} />
          </div>
          <div className="effort-stops" aria-hidden="true">
            {stops.map((level) => <span key={level} data-selected={level === value}>
              {level === "xhigh" ? "XHigh" : effortName(level)}
            </span>)}
          </div>
        </>
      )}
      <button type="button" className="effort-speed" aria-pressed={fast} disabled={!canFast}
        onClick={() => onFast(!fast)}>
        <span aria-hidden="true">ϟ</span> Fast mode
        <small>{canFast ? fast ? "On" : "Off" : "Unavailable"}</small>
      </button>
    </div>
  );
}
