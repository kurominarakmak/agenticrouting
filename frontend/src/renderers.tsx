import { Component, lazy, Suspense, type ReactNode } from "react";
const RichProse = lazy(() =>
  import("./prose").then((m) => ({ default: m.Prose })),
);
function PlainProse({text}:{text:string}){
  // Never run another Markdown parser while loading or retrying the rich-only chunk.
  return <div className="plain-prose">{text}</div>;
}
class RichTextBoundary extends Component<
  { text: string; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <>
        <PlainProse text={this.props.text}/>
        <p role="status">
          Rich formatting is unavailable. Your workspace and saved work remain
          accessible.
        </p>
        <button type="button" onClick={() => location.reload()}>
          Reload formatting
        </button>
      </>
    ) : (
      this.props.children
    );
  }
}
export function Prose({ text }: { text: string }) {
  return (
    <RichTextBoundary text={text}>
      <Suspense fallback={<PlainProse text={text}/>}>
        <RichProse text={text} />
      </Suspense>
    </RichTextBoundary>
  );
}
export function Json({
  value,
  label = "Details",
}: {
  value: unknown;
  label?: string;
}) {
  return (
    <details>
      <summary>{label}</summary>
      <pre>{JSON.stringify(value, null, 2)}</pre>
    </details>
  );
}
export type Block =
  | { type: "markdown"; text: string }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "terminal" | "diff"; text: string }
  | { type: "chart"; values: { label: string; value: number }[] };
const registry = {
  markdown: (b: Extract<Block, { type: "markdown" }>) => (
    <Prose text={b.text} />
  ),
  table: (b: Extract<Block, { type: "table" }>) => (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {b.headers.map((h, i) => (
              <th key={i}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {b.rows.slice(0, 100).map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ),
  terminal: (b: { text: string }) => <pre>{b.text}</pre>,
  diff: (b: { text: string }) => (
    <pre className="diff">
      {b.text.split("\n").map((l, i) => (
        <span
          key={i}
          className={l.startsWith("+") ? "add" : l.startsWith("-") ? "del" : ""}
        >
          {l}
          {"\n"}
        </span>
      ))}
    </pre>
  ),
  chart: (b: Extract<Block, { type: "chart" }>) => (
    <div aria-label="Observed counts">
      {b.values.map((v) => (
        <div key={v.label}>
          {v.label}: {v.value}
          <meter
            min={0}
            max={Math.max(1, ...b.values.map((x) => x.value))}
            value={v.value}
          />
        </div>
      ))}
    </div>
  ),
};
export function Structured({ value }: { value: unknown }) {
  if (!value || typeof value !== "object") return null;
  const b = value as Record<string, unknown>;
  if (
    (b.type === "markdown" || b.type === "terminal" || b.type === "diff") &&
    typeof b.text === "string"
  )
    return registry[b.type]({ text: b.text, type: b.type } as never);
  if (
    b.type === "table" &&
    Array.isArray(b.headers) &&
    b.headers.every((x) => typeof x === "string") &&
    Array.isArray(b.rows) &&
    b.rows.every(
      (r) => Array.isArray(r) && r.every((c) => typeof c === "string"),
    )
  )
    return registry.table(b as unknown as Extract<Block, { type: "table" }>);
  if (
    b.type === "chart" &&
    Array.isArray(b.values) &&
    b.values.length <= 50 &&
    b.values.every(
      (v) =>
        v &&
        typeof v === "object" &&
        typeof v.label === "string" &&
        typeof v.value === "number" &&
        Number.isFinite(v.value) &&
        v.value >= 0,
    )
  )
    return registry.chart(b as unknown as Extract<Block, { type: "chart" }>);
  return <Json value={value} label="Structured reference data" />;
}
