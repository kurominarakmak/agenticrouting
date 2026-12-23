import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, type Snapshot } from "../api";
import { Badge, Icon } from "../components/System";
import { Button } from "../vendor/Button";
import { Json } from "../renderers";
type Schema = {
  type?: string;
  title?: string;
  description?: string;
  enum?: unknown[];
  properties?: Record<string, Schema>;
  required?: string[];
  additionalProperties?: boolean | Schema;
  oneOf?: unknown;
  anyOf?: unknown;
  allOf?: unknown;
  $ref?: string;
};
type Listed = {
  name: string;
  description?: string;
  authorized?: boolean;
  inputSchema?: Schema;
};
type Result = {
  result?: {
    content?: Array<{ type: string; text?: string }>;
    isError?: boolean;
  };
  provenance?: { server: string; tool: string; audit_id: number };
};
const forbidden = (name: string, finance?: boolean) =>
  /(?:place|submit|create|cancel)[_-]?(?:order|trade)|(?:^|[_-])(?:buy|sell|transfer|withdraw|deposit)(?:$|[_-])/i.test(
    name,
  ) ||
  (!!finance &&
    /order|trade|buy|sell|transfer|withdraw|deposit|execute|cancel/i.test(
      name,
    ));
function scalar(s: Schema) {
  return (
    ["string", "number", "integer", "boolean"].includes(s.type || "") &&
    !s.$ref &&
    !s.oneOf &&
    !s.anyOf &&
    !s.allOf
  );
}
export function ToolConnection({
  server,
  token,
}: {
  server: Snapshot["tools"][number];
  token: string;
}) {
  const [tools, setTools] = useState<Listed[] | null>(null),
    [id, setId] = useState(""),
    [args, setArgs] = useState<Record<string, string>>({}),
    [raw, setRaw] = useState("{}");
  const [busy, setBusy] = useState<"discover" | "call" | null>(null),
    [error, setError] = useState(""),
    [result, setResult] = useState<Result | null>(null);
  const n = useRef(0);
  useEffect(
    () => () => {
      n.current++;
    },
    [server.name, server.enabled, token],
  );
  const allowed = (tools || []).filter(
    (t) =>
      t.authorized === true &&
      server.allowed_tools.includes(t.name) &&
      !forbidden(t.name, server.finance),
  );
  const tool = allowed.find((t) => t.name === id),
    schema = tool?.inputSchema || {},
    fields = Object.entries(schema.properties || {});
  const simple =
    schema.type === "object" &&
    schema.additionalProperties === false &&
    fields.every(([, s]) => scalar(s)) &&
    !schema.$ref &&
    !schema.oneOf &&
    !schema.anyOf &&
    !schema.allOf;
  function reset() {
    setArgs({});
    setRaw("{}");
    setError("");
    setResult(null);
  }
  async function discover() {
    if (busy || !server.enabled) return;
    const run = ++n.current;
    setBusy("discover");
    setTools(null);
    setId("");
    reset();
    try {
      const response = await api<{ tools: Listed[] }>(
        token,
        "/api/tools/discover",
        { server: server.name },
      );
      if (n.current === run) {
        const valid = response.tools.filter((t) => typeof t.name === "string");
        setTools(valid);
        setId(
          valid.find(
            (t) =>
              t.authorized &&
              server.allowed_tools.includes(t.name) &&
              !forbidden(t.name, server.finance),
          )?.name || "",
        );
      }
    } catch (e) {
      if (n.current === run) setError("Discovery failed. " + String(e));
    } finally {
      if (n.current === run) setBusy(null);
    }
  }
  async function call(e: FormEvent) {
    e.preventDefault();
    if (!tool || busy || !server.enabled) return;
    const run = ++n.current;
    setBusy("call");
    setError("");
    setResult(null);
    try {
      let values: unknown;
      if (simple) {
        values = Object.fromEntries(
          fields
            .filter(([k]) => args[k] !== undefined && args[k] !== "")
            .map(([k, s]) => [
              k,
              s.type === "boolean"
                ? args[k] === "true"
                : s.type === "number" || s.type === "integer"
                  ? Number(args[k])
                  : args[k],
            ]),
        );
      } else {
        try {
          values = JSON.parse(raw);
        } catch {
          throw new Error("Enter a valid JSON object for the arguments.");
        }
        if (
          values === null ||
          Array.isArray(values) ||
          typeof values !== "object"
        )
          throw new Error("Tool arguments must be a JSON object.");
      }
      const response = await api<Result>(token, "/api/tools/call", {
        server: server.name,
        tool: tool.name,
        arguments: values,
      });
      if (n.current === run) setResult(response);
    } catch (e) {
      if (n.current === run) setError(String(e));
    } finally {
      if (n.current === run) setBusy(null);
    }
  }
  return (
    <fieldset className="tool-connection">
      <legend>
        <Icon name="plug" />
        {server.name}
      </legend>
      <div className="record-heading">
        <span>
          {server.transport} · {server.allowed_tools.length} configured tool
          {server.allowed_tools.length === 1 ? "" : "s"}
        </span>
        <Badge tone={server.enabled ? "neutral" : "attention"}>
          {server.enabled ? "Configured" : "Disabled"}
        </Badge>
      </div>
      <Button
        variant="outline"
        disabled={!server.enabled || !!busy}
        onClick={() => void discover()}
      >
        {busy === "discover" ? "Discovering…" : "Discover tools"}
      </Button>
      {error && (
        <p role="alert" className="inline-error">
          {error}
        </p>
      )}
      {tools && !allowed.length && (
        <p role="status">No authorized read-only tools were found.</p>
      )}
      {!!allowed.length && (
        <form onSubmit={call}>
          <label>
            Read-only tool
            <select
              value={id}
              disabled={!!busy}
              onChange={(e) => {
                setId(e.target.value);
                reset();
              }}
            >
              {allowed.map((t) => (
                <option key={t.name} value={t.name}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          {tool?.description && <p className="subtle">{tool.description}</p>}
          {simple ? (
            fields.map(([key, s]) => {
              const title =
                (s.title || key) +
                (schema.required?.includes(key) ? " (required)" : "");
              const common = {
                value: args[key] ?? "",
                required: schema.required?.includes(key),
                disabled: !!busy,
                onChange: (evt: { target: { value: string } }) => {
                  setArgs((old) => ({ ...old, [key]: evt.target.value }));
                  setResult(null);
                  setError("");
                },
              };
              return (
                <label key={key}>
                  {title}
                  {s.type === "boolean" || s.enum ? (
                    <select {...common}>
                      <option value="">Not set</option>
                      {(s.enum || [true, false]).map((v) => (
                        <option key={String(v)}>{String(v)}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      {...common}
                      type={
                        s.type === "number" || s.type === "integer"
                          ? "number"
                          : "text"
                      }
                      step={s.type === "number" ? "any" : undefined}
                    />
                  )}
                </label>
              );
            })
          ) : (
            <label>
              Arguments (JSON object)
              <textarea
                value={raw}
                disabled={!!busy}
                maxLength={16000}
                onChange={(e) => {
                  setRaw(e.target.value);
                  setResult(null);
                  setError("");
                }}
              />
              <Json value={schema} label="Argument schema" />
            </label>
          )}
          <Button variant="outline" type="submit" disabled={!tool || !!busy}>
            {busy === "call" ? "Running read…" : "Run read-only tool"}
          </Button>
        </form>
      )}
      {result && (
        <section aria-label="Tool result" className="tool-result">
          <strong>
            {result.result?.isError ? "Tool returned an error" : "Tool result"}
          </strong>
          {(result.result?.content || [])
            .filter((c) => c.type === "text" && typeof c.text === "string")
            .map((c, i) => (
              <pre key={i}>{c.text}</pre>
            ))}
          {result.provenance && (
            <small>
              Source: {result.provenance.server} / {result.provenance.tool} ·
              Receipt {result.provenance.audit_id}
            </small>
          )}
          <Json value={result} label="Full tool result" />
        </section>
      )}
    </fieldset>
  );
}
