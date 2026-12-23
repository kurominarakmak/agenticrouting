import { useEffect, useState } from "react";
import { api } from "./api";
interface AgentEvent {
  cursor: number;
  task_id: string;
  revision: number;
  execution_id: string;
  sequence: number;
  timestamp: number;
  runtime: string;
  model: string;
  event_type: string;
  payload: Record<string, unknown>;
}
interface Replay {
  events: AgentEvent[];
  cursor: number;
  revision: number;
  has_more: boolean;
}
export function EventTimeline({
  task,
  revision,
  token,
}: {
  task: string;
  revision: number;
  token: string;
}) {
  const [events, setEvents] = useState<AgentEvent[]>([]),
    [error, setError] = useState(""),
    [replayed, setReplayed] = useState(false);
  useEffect(() => {
    const scope = new AbortController();
    const { signal } = scope;
    const query = new URLSearchParams({ task, revision: String(revision) });
    let cursor = 0;
    let retry: ReturnType<typeof setTimeout> | undefined;
    setEvents([]);
    setReplayed(false);
    setError("");

    // Append one React update per page/packet group, never another task, revision or cursor.
    function append(candidates: AgentEvent[]) {
      if (signal.aborted) return;
      const next = candidates.filter((e) => {
        if (
          e.task_id !== task ||
          e.revision !== revision ||
          !Number.isSafeInteger(e.cursor) ||
          e.cursor <= cursor
        )
          return false;
        cursor = e.cursor;
        return true;
      });
      if (next.length) setEvents((prev) => [...prev, ...next].slice(-5000));
    }

    async function follow() {
      try {
        let more = true;
        while (!signal.aborted && more) {
          query.set("after", String(cursor));
          const page = await api<Replay>(
            token,
            "/api/events?" + query,
            undefined,
            signal,
          );
          if (signal.aborted) return;
          if (page.revision !== revision)
            throw Error(
              "The task revision changed. Open the current task to see its events.",
            );
          const from = cursor;
          append(page.events);
          more = page.has_more;
          if (more && cursor <= from)
            throw Error("The event cursor did not advance.");
        }
        if (signal.aborted) return;
        setReplayed(true);
        while (!signal.aborted) {
          query.set("after", String(cursor));
          const response = await fetch("/api/events/stream?" + query, {
            headers: { Authorization: `Bearer ${token}` },
            signal,
          });
          if (!response.ok || !response.body)
            throw Error("The live stream is unavailable.");
          // Only the explicit server marker signals a healthy planned renewal. An abrupt EOF
          // or real fetch failure remains visible and replays forward from the last observed cursor.
          let renewal = false,
            pending = "";
          const reader = response.body.getReader(),
            decoder = new TextDecoder();
          setError("");
          try {
            while (!signal.aborted) {
              const { value, done } = await reader.read();
              if (done) {
                if (!renewal)
                  throw Error("The live connection ended unexpectedly.");
                break;
              }
              pending += decoder.decode(value, { stream: true });
              let at;
              const arrived: AgentEvent[] = [];
              while ((at = pending.indexOf("\n\n")) >= 0) {
                const packet = pending.slice(0, at).split("\n");
                pending = pending.slice(at + 2);
                const type = packet
                  .find((line) => line.startsWith("event:"))
                  ?.slice(6)
                  .trim();
                if (type === "reset")
                  throw Error(
                    "The task revision changed. Open the current task to see its events.",
                  );
                if (type === "renew") {
                  renewal = true;
                  continue;
                }
                const data = packet.find((line) => line.startsWith("data:"));
                if (data)
                  arrived.push(
                    JSON.parse(data.slice(5).trimStart()) as AgentEvent,
                  );
              }
              append(arrived);
            }
          } finally {
            reader.releaseLock();
          }
        }
      } catch (cause) {
        if (signal.aborted) return;
        const detail = cause instanceof Error ? cause.message : "";
        setError("Reconnecting to recorded events. " + detail);
        retry = setTimeout(follow, 1500);
      }
    }
    void follow();
    return () => {
      scope.abort();
      clearTimeout(retry);
    };
  }, [task, revision, token]);
  return (
    <section aria-label="Agent event timeline">
      <h2>Agent events</h2>
      <small>
        Durable replay and live execution facts · revision {revision}
      </small>
      {!replayed && !error && <p role="status">Loading recorded events…</p>}
      {error && <p role="status">{error}</p>}
      <ol>
        {events.map((e) => (
          <li key={e.cursor} data-cursor={e.cursor}>
            <strong>{e.event_type.replaceAll(".", " ")}</strong>
            <small>
              {new Date(e.timestamp * 1000).toLocaleTimeString()} · {e.runtime}{" "}
              · {e.model} · execution {e.execution_id} / {e.sequence}
            </small>
            {typeof e.payload.tool === "string" ? (
              <code>{e.payload.tool}</code>
            ) : null}
            {typeof e.payload.activity === "string" ? (
              <p>{e.payload.activity}</p>
            ) : null}
            {typeof e.payload.exit_code === "number" ? (
              <span>Exit {String(e.payload.exit_code)}</span>
            ) : null}
          </li>
        ))}
      </ol>
      {replayed && !events.length && !error && (
        <p>No execution events recorded for this revision yet.</p>
      )}
    </section>
  );
}
