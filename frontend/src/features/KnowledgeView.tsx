import { useEffect, useRef, useState } from "react";
import { api, type Snapshot } from "../api";
import {
  Badge,
  EmptyState,
  Icon,
  PageHeading,
  Panel,
} from "../components/System";
import { ResourceBoundary } from "../components/ResourceBoundary";
import { Button } from "../vendor/Button";
import { Json } from "../renderers";
import { ToolConnection } from "./ToolConnection";
import { Memory } from "./Memory";
import { ProjectWiki, type WikiPatch } from "./ProjectWiki";
import { WorkspaceResearch, FixProposals } from "./WorkspaceResearch";
type Match = { id: string; path: string; ordinal: number; text: string };
import { FixEvidence, type SavedFix } from "../components/FixEvidence";
const sections = {
  wiki: "Repo wiki",
  files: "Indexed files",
  fixes: "Saved fixes",
  notes: "Workspace notes",
  research: "Goals and experiments",
} as const;
type Section = keyof typeof sections;

/** Keep the last search and the chosen section when users leave to inspect a task. */
export function useKnowledge(active: boolean, token: string) {
  const [section, setSection] = useState<Section>("files"),
    [query, setQuery] = useState("");
  const [matches, setMatches] = useState<Match[] | null>(null),
    [finding, setFinding] = useState(false),
    [queryError, setQueryError] = useState("");
  const [fixes, setFixes] = useState<SavedFix[] | null>(null),
    [fixError, setFixError] = useState(""),
    [retryFixes, setRetryFixes] = useState(0);
  const serial = useRef(0);
  useEffect(() => {
    if (!active || section !== "files") {
      serial.current++;
      setFinding(false);
    }
    return () => {
      serial.current++;
    };
  }, [active, section, token]);
  useEffect(() => {
    if (!active || section !== "fixes" || !token) return;
    let live = true;
    setFixes(null);
    setFixError("");
    api<SavedFix[]>(token, "/api/memory/verified-fix").then(
      (rows) => {
        if (live) setFixes(rows);
      },
      (e) => {
        if (live) setFixError(String(e));
      },
    );
    return () => {
      live = false;
    };
  }, [active, section, token, retryFixes]);
  async function search() {
    if (!query.trim()) return;
    const current = ++serial.current;
    setFinding(true);
    setMatches(null);
    setQueryError("");
    try {
      const reply = await api<{ results: Match[] }>(
        token,
        "/api/knowledge?q=" + encodeURIComponent(query.trim()),
      );
      if (current === serial.current) setMatches(reply.results);
    } catch (e) {
      if (current === serial.current) setQueryError(String(e));
    } finally {
      if (current === serial.current) setFinding(false);
    }
  }
  return {
    section,
    setSection,
    query,
    edit: (text: string) => {
      serial.current++;
      setFinding(false);
      setMatches(null);
      setQueryError("");
      setQuery(text);
    },
    finding,
    matches,
    queryError,
    search,
    fixes,
    fixError,
    refetch: () => setRetryFixes((n) => n + 1),
  };
}
type Action = (path: string, data: unknown) => Promise<unknown>;
export function KnowledgeView({
  model: k,
  snapshot: s,
  token,
  action,
  open,
  openPatch,
}: {
  model: ReturnType<typeof useKnowledge>;
  snapshot: Snapshot | null;
  token: string;
  action: Action;
  open: (id: string) => void;
  openPatch: (patch: WikiPatch) => void;
}) {
  const [syncing, setSyncing] = useState<string | null>(null),
    [synced, setSynced] = useState("");
  const syncLock = useRef(false);
  async function sync(name: string) {
    if (syncLock.current) return;
    syncLock.current = true;
    setSyncing(name);
    setSynced("");
    try {
      if (await action("/api/knowledge/index", { root: name })) setSynced(name);
    } finally {
      syncLock.current = false;
      setSyncing(null);
    }
  }
  return (
    <>
      <PageHeading
        label="Workspace library"
        title="Knowledge"
        description="Find indexed sources, verified fixes, and the notes your agents can use."
      />
      <div
        className="section-switch"
        role="group"
        aria-label="Knowledge sections"
      >
        {(Object.entries(sections) as [Section, string][]).map(
          ([id, title]) => (
            <Button
              key={id}
              aria-pressed={k.section === id}
              onClick={() => k.setSection(id)}
            >
              {title}
            </Button>
          ),
        )}
      </div>
      {k.section === "wiki" && (
        <ResourceBoundary
          loading={!s}
          waiting="Loading repositories…"
          none={null}
        >
          <ProjectWiki
            repos={s?.resources.repositories ?? []}
            token={token}
            open={open}
            openPatch={openPatch}
          />
        </ResourceBoundary>
      )}
      {k.section === "files" && (
        <>
          <form
            className="toolbar knowledge-search"
            onSubmit={(e) => {
              e.preventDefault();
              void k.search();
            }}
          >
            <label className="input-wrap">
              <Icon name="search" />
              <input
                aria-label="Search knowledge"
                placeholder="Search indexed files…"
                value={k.query}
                onChange={(e) => k.edit(e.target.value)}
              />
            </label>
            <Button
              variant="outline"
              type="submit"
              disabled={!k.query.trim() || k.finding}
            >
              Search
            </Button>
          </form>
          {k.finding && <p role="status">Searching indexed files…</p>}
          {k.queryError && (
            <div className="inline-error">
              <p role="alert">{k.queryError}</p>
              <Button variant="outline" onClick={() => void k.search()}>
                Retry search
              </Button>
            </div>
          )}
          {k.matches && (
            <section
              className="surface-panel"
              aria-labelledby="knowledge-results"
            >
              <h2 id="knowledge-results">Search results</h2>
              {k.matches.length === 0 ? (
                <p role="status">No matching files.</p>
              ) : (
                k.matches.map((m) => (
                  <article className="record-row" key={m.id + ":" + m.ordinal}>
                    <h3>{m.path.split("/").at(-1)}</h3>
                    <p className="knowledge-excerpt">{m.text}</p>
                    <details>
                      <summary>Source details</summary>
                      <p>{m.path}</p>
                      <Json value={m} label="Provenance record" />
                    </details>
                  </article>
                ))
              )}
            </section>
          )}
          <Panel
            icon="repo"
            title="Source collections"
            description="Sync an allowlisted folder to make it searchable."
          >
            <ResourceBoundary
              loading={!s}
              empty={!s?.knowledge.roots.length}
              waiting="Loading sources…"
              none={
                <EmptyState icon="file" title="No source folders configured." />
              }
            >
              {s?.knowledge.roots.map((x) => (
                <article className="record-row" key={x.id}>
                  <div className="record-heading">
                    <strong>{x.id}</strong>
                    <Badge>
                      {x.share_frontier
                        ? "Remote model sharing allowed"
                        : "Local only"}
                    </Badge>
                  </div>
                  <p className="path-label">{x.path}</p>
                  <Button
                    variant="outline"
                    disabled={!!syncing}
                    onClick={() => void sync(x.id)}
                  >
                    {syncing === x.id ? "Syncing…" : "Sync"}
                  </Button>
                  {synced === x.id && (
                    <small role="status">Index refreshed.</small>
                  )}
                </article>
              ))}
            </ResourceBoundary>
          </Panel>
          <Panel
            icon="plug"
            title="Connected tools"
            description="Discover and run only tools your workspace permits to read."
          >
            <ResourceBoundary
              loading={!s}
              empty={!s?.tools.length}
              waiting="Loading connections…"
              none={
                <EmptyState
                  icon="plug"
                  title="No tools connected."
                  description="Add an allowed server in the local configuration to make it available here."
                />
              }
            >
              {s?.tools.map((t) => (
                <ToolConnection
                  key={JSON.stringify([t.name, t.enabled, t.allowed_tools])}
                  server={t}
                  token={token}
                />
              ))}
            </ResourceBoundary>
          </Panel>
        </>
      )}
      {k.section === "fixes" && (
        <section className="surface-panel" aria-label="Saved fixes">
          <ResourceBoundary
            loading={k.fixes === null}
            error={k.fixError}
            empty={!k.fixes?.length}
            retry={k.refetch}
            waiting="Loading saved fixes…"
            none={
              <EmptyState
                icon="check"
                title="No saved fixes yet."
                description="Save a verified fix from a completed task to find it here."
              />
            }
          >
            {k.fixes?.map((f) => (
              <FixEvidence
                key={f.task_id + ":" + f.revision}
                fix={f}
                open={open}
              />
            ))}
          </ResourceBoundary>
        </section>
      )}
      {k.section === "research" && (
        <WorkspaceResearch
          token={token}
          repositories={s?.resources.repositories ?? []}
          open={open}
        />
      )}
      {k.section === "fixes" && <FixProposals token={token} open={open} />}
      {k.section === "notes" && (
        <>
          <Memory save={(data) => action("/api/memory", data)} />
          <Panel
            icon="knowledge"
            title="Saved notes"
            description="Reference material and preferences retained by this workspace."
          >
            <ResourceBoundary
              loading={!s}
              empty={!s?.knowledge.memories.length}
              waiting="Loading notes…"
              none={<EmptyState icon="knowledge" title="No notes saved yet." />}
            >
              {s?.knowledge.memories.map((m, i) => (
                <article className="record-row" key={i}>
                  <Badge>{m.kind}</Badge>
                  <p className="knowledge-excerpt">{m.text}</p>
                  <small>
                    {m.frontier ? "Remote model sharing allowed" : "Local only"}
                  </small>
                </article>
              ))}
            </ResourceBoundary>
          </Panel>
        </>
      )}
    </>
  );
}
