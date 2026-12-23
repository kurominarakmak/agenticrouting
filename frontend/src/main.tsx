import { EffortControl, effortName } from "./EffortControl";
import { AgentActivity } from "./AgentActivity";
import { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { Button } from "./vendor/Button";
import { api, stream, type Task, type Snapshot } from "./api";
import { Prose, Json, Structured } from "./renderers";
import { AgentSettings } from "./AgentSettings";

import {AppearanceControl,useAppearance} from "./components/Appearance";
import {Badge,EmptyState,Icon,Modal,PageHeading,Panel,TaskCard} from "./components/System";
import {Topbar,Sidebar,type Page} from "./components/WorkspaceShell";
import {CommandMenu} from "./components/CommandMenu";
import {ChatWelcome} from "./features/ChatWelcome";
import {TasksView} from "./features/TasksView";
import {ModelsView} from "./features/ModelsView";
import {KnowledgeView,useKnowledge} from "./features/KnowledgeView";
import {TaskInspector} from "./features/TaskInspector";
import {Notifications} from "./features/Notifications";
import {ApiError} from "./api";
import "./tokens.css";
import "./style.css";
import "./workspace.css";
const workflowLabels = {
  single: "Single Agent",
  team: "Agent Team",
  local: "Local Agent (DSH)",
  answer: "Background answer",
};

function App({disconnect,authNotice}:{disconnect:(reason?:string)=>void;authNotice:string}) {
  const theme=useAppearance(),[searchOpen,setSearchOpen]=useState(false);
  const [historyBusy,setHistoryBusy]=useState(false),[nextOffset,setNextOffset]=useState<number|null|undefined>(undefined);
  const navigationSerial=useRef(0),draftSerial=useRef(0),historySerial=useRef(0);
  const inputRef=useRef<HTMLTextAreaElement>(null), draftByThread=useRef(new Map<string,string>());
  const [submission,setSubmission]=useState<{owner:string;text:string}|null>(null);
  const [token, setToken] = useState(sessionStorage.getItem("pawToken") || ""),
    [entry, setEntry] = useState(""),
    [s, setS] = useState<Snapshot | null>(null),
    [conversation, setConversation] = useState(
      localStorage.getItem("pawConversation") || "",
    ),
    [page, setPage] = useState<Page>("Chat"),
    [selected, setSelected] = useState<string | null>(null),
    [error, setError] = useState(authNotice),
    [connectionError, setConnectionError] = useState(""),
    [busy, setBusy] = useState(false),
    [live, setLive] = useState(""),
    [prompt, setPrompt] = useState(""),
    [route, setRoute] = useState("auto"),
    [intent, setIntent] = useState<"ask" | "task">("ask"),
    [workflow, setWorkflow] = useState<keyof typeof workflowLabels>("single"),
    [model, setModel] = useState(""),
    [customModel, setCustomModel] = useState(false),
    [effort, setEffort] = useState(""),
    [fast, setFast] = useState(false),
    [repo, setRepo] = useState("demo"),
    [additionalRepos, setAdditionalRepos] = useState<string[]>([]),
    [projectDependencies, setProjectDependencies] = useState<Record<string, string>>({}),
    [projectInstructions, setProjectInstructions] = useState<Record<string, string>>({}),
    [drawer, setDrawer] = useState(false),
    [notifications, setNotifications] = useState(false),
    [activityPreference, setShowActivity] = useState<boolean | null>(null),
    [history, setHistory] = useState<Task[]>([]),
    [olderConversations, setOlderConversations] = useState<
      Snapshot["conversations"]
    >([]);
  const viewScope=useRef({token,conversation,selected,page});viewScope.current={token,conversation,selected,page};
  const sameRequest=(owner:typeof viewScope.current)=>{const now=viewScope.current;return owner.token===now.token&&owner.conversation===now.conversation&&owner.selected===now.selected;};
  const showActivity = activityPreference ?? (Boolean(conversation) && window.matchMedia("(min-width: 1080px)").matches);
  const knowledge=useKnowledge(page==="Knowledge",token);
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawer(false);
      if ((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"&&viewScope.current.token&&!document.querySelector("dialog[open]")) {
        e.preventDefault();setDrawer(false);setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, []);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const drawerToggle = useRef<HTMLButtonElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const focusMainAfterMenu = useRef(false);
  const drawerClose = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!drawer) return;
    const workspace = workspaceRef.current;
    if (workspace) workspace.inert = true;
    drawerClose.current?.focus();
    const desktop = window.matchMedia("(min-width: 960px)");
    const closeOnResize = () => { if (desktop.matches) setDrawer(false); };
    desktop.addEventListener("change", closeOnResize);
    return () => {
      desktop.removeEventListener("change", closeOnResize);
      if (workspace) workspace.inert = false;
      requestAnimationFrame(() => {
        const target = focusMainAfterMenu.current ? mainRef.current : drawerToggle.current;
        focusMainAfterMenu.current = false;
        target?.focus();
      });
    };
  }, [drawer]);
  const lastNotification = useRef(0);
  const latest = useRef(0);
  async function refresh() {
    const owner={token,conversation,selected,page};if (!token||!sameRequest(owner)) return;
    const n = ++latest.current;
    try {
      const data = await api<Snapshot>(
        token,
        "/api/state?conversation=" +
          encodeURIComponent(conversation) +
          (selected ? "&task=" + encodeURIComponent(selected) : ""),
      );
      if (n === latest.current && sameRequest(owner)) {
        if (
          data.settings.notifications &&
          lastNotification.current &&
          "Notification" in window &&
          Notification.permission === "granted"
        )
          for (const n of data.notifications.filter(
            (n) => n.id > lastNotification.current,
          ))
            new Notification("Syntropic", { body: n.text, tag: String(n.id) });
        lastNotification.current = Math.max(
          lastNotification.current,
          ...data.notifications.map((n) => n.id),
        );
        setS(data);
        setRepo((current) => current === "__project_alias__" || data.resources.repositories.includes(current)
          ? current
          : (data.resources.repositories[0] || ""));
        setConnectionError("");
      }
    } catch (e) {
      if(n!==latest.current||!sameRequest(owner))return;
      if(e instanceof ApiError && e.status===401){disconnect("Your session expired. Reconnect with your current service token.");return;}
      setConnectionError("Could not refresh the workspace. Reconnecting…");
    }
  }
  useEffect(() => {
    let stopped=false,id:number|undefined;
    async function poll(){await refresh();if(!stopped)id=window.setTimeout(poll,2500);}
    void poll();
    return ()=>{stopped=true;window.clearTimeout(id);latest.current++;};
  }, [token, conversation, selected]);
  function navigate(next:Page) {
    navigationSerial.current++;
    if(drawer)focusMainAfterMenu.current=true;setDrawer(false);setPage(next);
  }
  function choose(id: string, restoredDraft?:string) {
    if(id!==viewScope.current.conversation||restoredDraft!==undefined){draftSerial.current++;setPrompt(restoredDraft??draftByThread.current.get(id)??"");}
    navigationSerial.current++;
    if (!id) {
      chooseIntent("ask");
    }
    setConversation(id);
    if (drawer) focusMainAfterMenu.current = true;
    localStorage.setItem("pawConversation", id);
    setPage("Chat");setDrawer(false);
  }
  async function action(path: string, data: unknown) {
    const owner={...viewScope.current};setError("");
    try {
      const out = await api<unknown>(token, path, data);
      await refresh();
      return out;
    } catch (e) {
      if(sameRequest(owner)&&owner.page===viewScope.current.page)setError(String(e));
    }
  }
  const tasks = [
      ...(s?.tasks || []),
      ...history.filter((t) => !s?.tasks.some((x) => x.id === t.id)),
    ],
    active = tasks.filter(
      (t) => !["done", "archived", "cancelled"].includes(t.status),
    ),
    task = tasks.find((t) => t.id === selected);
  const attention = active.filter((t) => ["awaiting_approval", "review", "blocked", "failed", "triage"].includes(t.status));
  const conversations=[...(s?.conversations||[]),...olderConversations.filter(c=>!s?.conversations.some(x=>x.id===c.id))];
  const unread=s ? s.notification_unread_total ?? s.notifications.filter(n=>n.seen===0||n.seen===false).length : undefined;
  const windowOffset=nextOffset===undefined ? s?.task_next_offset===undefined ? (s&&s.task_total>100?100:null) : s.task_next_offset : nextOffset;
  function openTask(id:string){navigationSerial.current++;setSelected(id);setDrawer(false);setError("");}
  const notice=error||connectionError;
  function card(t:Task){return <TaskCard key={t.id} task={t} onOpen={openTask}/>;}
  const pendingReply = useRef<AbortController | null>(null);
  useEffect(()=>()=>{pendingReply.current?.abort();historySerial.current++;},[]);
  function stopWaiting() {
    pendingReply.current?.abort();
    pendingReply.current = null;
    setBusy(false);setSubmission(null);
    setLive("");
    setError("Stopped waiting. Check Chat or Tasks before sending again.");
    void refresh();
  }

  async function send() {
    if (!canSend || pendingReply.current) return;
    const controller = new AbortController(), dispatch=navigationSerial.current, draft=draftSerial.current;
    const submitted=prompt, source=conversation;
    pendingReply.current = controller;
    setBusy(true);setSubmission({owner:source,text:submitted});
    setLive(multiProjectRepos.length ? "Creating repository tasks…" : "Selecting a compatible runtime…");
    projectPicker.current?.removeAttribute("open");
    setError("");
    const selectedProjects = intent === "task" && multiProjectRepos.length ? [repo, ...multiProjectRepos] : undefined;
    let received = false,
      output = "";
    try {
      await stream(
        token,
        {
          text: prompt,
          conversation: conversation || null,
          repo: intent === "ask" ? "" : repo,
          projects: selectedProjects,
          project_dependencies: selectedProjects && Object.fromEntries(Object.entries(projectDependencies)
            .filter(([project, upstream]) => selectedProjects.includes(project) && selectedProjects.includes(upstream))),
          project_instructions: selectedProjects && Object.fromEntries(Object.entries(projectInstructions)
            .filter(([project, note]) => selectedProjects.includes(project) && note.trim())),
          workflow: intent === "ask" ? "ask" : workflow,
          override: model ? route + "|" + model : route,
          reasoning_effort: selectedEffort || undefined,
          fast_mode: canFast && fast,
        },
        (e) => {
          if (controller.signal.aborted) return;
          if (e.type === "delta") {
            output += e.text;
            setLive(output);
          }
          if (e.type === "error") throw Error(e.error);
          if (e.type === "result") {
            received = true;
            if(dispatch===navigationSerial.current&&viewScope.current.page==="Chat"&&source===viewScope.current.conversation){
              const latestDraft=draftByThread.current.get(source)||"";
              const keep=draft===draftSerial.current&&latestDraft===submitted?"":latestDraft;
              if(source!==e.data.conversation)draftByThread.current.delete(source);
              draftByThread.current.set(e.data.conversation,keep);
              // A stream result is navigation only while its originating context still owns it.
              choose(e.data.conversation,keep);
            }
          }
        },
        controller.signal,
      );
      if (!received)
        throw Error(
          "Connection closed before final result. Check history before retrying.",
        );
    } catch (e) {
      if (pendingReply.current === controller&&dispatch===navigationSerial.current) setError(String(e));
    } finally {
      if (pendingReply.current === controller) {
        pendingReply.current = null;
        setBusy(false);setSubmission(null);
        setLive("");
        await refresh();
      }
    }
  }
  const linkedMessages=new Set<string>();
  function newDraft(kind:"ask"|"task",example?:string){
    choose("");chooseIntent(kind);
    if(example&&!(draftByThread.current.get("")||"").trim()){draftByThread.current.set("",example);setPrompt(example);draftSerial.current++;}
    requestAnimationFrame(()=>inputRef.current?.focus());
  }
  async function loadMoreTasks(){
    if(windowOffset==null||historyBusy)return;
    const serial=++historySerial.current;setHistoryBusy(true);setError("");
    try{const page=await api<Snapshot>(token,"/api/state?offset="+windowOffset);
      if(serial!==historySerial.current)return;
      setHistory(old=>[...new Map([...old,...page.tasks].map(t=>[t.id,t])).values()]);
      setNextOffset(page.task_next_offset===undefined?(windowOffset+100<page.task_total?windowOffset+100:null):page.task_next_offset);
    }catch(e){if(serial===historySerial.current)setError(String(e));}finally{if(serial===historySerial.current)setHistoryBusy(false);}
  }
  const relatedTasks = task ? tasks.filter((t) =>
    t.parent_id === task.id || task.dependencies.includes(t.id) || task.route.upstream_task === t.id,
  ) : [];
  const activityOpen = page === "Chat" && showActivity;
  const replyHere=busy&&submission?.owner===conversation;
  const chatStart = page === "Chat" && !conversation && !replyHere && !activityOpen;
  const chatMessages = s?.conversation === conversation ? s?.messages ?? [] : [];
  const nativeRoutes = ["codex-chatgpt", "claude-subscription", "glm-coding-plan"];
  const providers = (s?.registry.providers || []).filter((p) => p.enabled).map((p) => "provider:" + p.id);
  const routes = intent === "ask" ? [
    "auto", "local-only",
    ...(s?.registry.runtimes.filter((r) => ["ollama", "lmstudio"].includes(r.harness)).map((r) => r.id) || []),
    ...nativeRoutes, ...providers,
  ] : workflow === "local" ? ["dsh-local"] : [
    ...nativeRoutes, ...(workflow === "answer" ? providers : []),
  ];
  const provider = s?.registry.providers?.find((p) => "provider:" + p.id === route);
  const supportsModelOverride = nativeRoutes.includes(route);
  const runtime = s?.registry.runtimes.find((item) => item.id === route);
  const configuredModel = runtime?.default_model !== undefined
    ? runtime.default_model || "" : runtime?.models?.[0] || runtime?.model || "";
  const chooseModel = !model && (route.startsWith("provider:") || (supportsModelOverride && !configuredModel));
  const activeModel = model || configuredModel;
  const providerSettings = provider && s?.settings.orchestration?.providers[provider.id];
  const providerEfforts = providerSettings?.type === "openai" ||
    (providerSettings?.type === "openai-compatible" && providerSettings.reasoning_parameter === "reasoning_effort")
    ? providerSettings.reasoning_efforts_by_model?.[model] : undefined;
  const availableEfforts = runtime?.reasoning_efforts_by_model?.[activeModel] || providerEfforts || [];
  const selectedEffort = availableEfforts.includes(effort) ? effort : "";
  const workerRole = s?.settings.orchestration?.roles.worker;
  const savedEffort = workerRole?.runtime === route && workerRole.model === activeModel
    ? workerRole.reasoning_effort : undefined;
  const defaultEffort = savedEffort || (activeModel === configuredModel ? runtime?.reasoning_effort : undefined)
    || runtime?.default_efforts_by_model?.[activeModel];
  const effortLabel = selectedEffort || (defaultEffort && availableEfforts.includes(defaultEffort) ? defaultEffort : "");
  const canFast = !!runtime?.fast_models?.includes(activeModel);
  const effortControl = () => (
    <EffortControl levels={availableEfforts} value={effortLabel} hasDefault={!defaultEffort || !availableEfforts.includes(defaultEffort)} fast={fast && canFast}
      canFast={canFast} onChange={setEffort} onFast={setFast} />
  );
  const modelLabel = model || configuredModel || (chooseModel ? "Choose model" : route === "auto" ? "Auto model" : route === "local-only" ? "Local only" : "Model");
  function changeRuntime(next: string) {
    setRoute(next);
    setModel("");
    setCustomModel(false);
    setEffort("");
    setFast(false);
  }
  function chooseIntent(next: "ask" | "task") {
    setIntent(next);
    changeRuntime(next === "ask" ? "auto" : workflow === "local" ? "dsh-local" : "codex-chatgpt");
  }
  const runtimeName = (id: string) => s?.registry.runtimes.find((runtime) => runtime.id === id)?.name
    || s?.registry.providers?.find((p) => "provider:" + p.id === id)?.name
    || ({ auto: "Automatic routing", "local-only": "Local only", "codex-chatgpt": "Codex CLI" } as Record<string, string>)[id]
    || id;
  const repositories = s?.resources.repositories ?? [];
  const projectPicker = useRef<HTMLDetailsElement>(null);
  const canAddProjects = (workflow === "single" || workflow === "team") && repositories.includes(repo) && repositories.length > 1;
  const multiProjectRepos = canAddProjects ? repositories.filter((name) => name !== repo && additionalRepos.includes(name)) : [];
  const canSend = Boolean(s && !busy && prompt.trim() && !chooseModel && (intent === "ask" || repo));
  return (
    <>
      <div className={drawer ? "shell sidebar-open" : "shell"}>
        <Sidebar drawer={drawer} closeRef={drawerClose} onClose={()=>setDrawer(false)} page={page} navigate={navigate}
          onNew={()=>newDraft("ask")} attention={attention} openTask={openTask} conversations={conversations} choose={choose}
          active={conversation} loading={!s} more={s&&s.conversation_total>conversations.length?<Button onClick={async()=>{
            try{const older=await api<Snapshot["conversations"]>(token,"/api/conversations?offset="+conversations.length);
              setOlderConversations(old=>[...new Map([...old,...older].map(c=>[c.id,c])).values()]);
            }catch(e){setError(String(e));}
          }}>Older conversations</Button>:null}/>
        <div className={["workspace", activityOpen && "activity-open", chatStart && "chat-start"].filter(Boolean).join(" ")} ref={workspaceRef}>
          <Topbar toggleRef={drawerToggle} drawer={drawer} toggle={()=>setDrawer(!drawer)} page={page}
            conversationTitle={conversation?conversations.find(c=>c.id===conversation)?.title||"Conversation":"New conversation"} worker={connectionError?undefined:s?.worker.online}
            showActivity={showActivity} onActivity={()=>setShowActivity(!showActivity)} onSearch={()=>setSearchOpen(true)}
            unread={unread} onInbox={()=>setNotifications(true)}/>
          {notice && token && !task && !notifications && (
            <p role="alert" className="notice">
              {notice}
            </p>
          )}
          <main id="main" ref={mainRef} tabIndex={-1} className={page === "Chat" ? "chat-main" : page === "Tasks" ? "tasks-main" : "settings-main"}>
            {page === "Chat" && showActivity && (
              <AgentActivity
                tasks={tasks.filter((task) => task.conversation === conversation)}
                calls={s?.conversation === conversation ? s?.agent_calls ?? [] : []}
                messages={s?.conversation === conversation ? s?.messages ?? [] : []}
                busy={replyHere}
                openTask={openTask}
              />
            )}
            {page === "Chat" && (
              <div className="chat-stream">
                {!conversation && !replyHere && (
                  <ChatWelcome intent={intent} start={newDraft}/>
                )}
                {chatMessages.map((m) => {
                  let meta: Record<string, unknown> = {};
                  try {
                    meta = JSON.parse(m.meta || "{}");
                  } catch {}
                  if (meta.project_request === true) return null;
                  const messageRepo = m.task_id ? tasks.find((task) => task.id === m.task_id && task.route.multi_project)?.repo : undefined;
                  const candidates = Array.isArray(meta.task_ids) ? meta.task_ids : [m.task_id];
                  const links = m.role === "assistant" ? candidates.flatMap((id) => {
                    if (typeof id !== "string" || linkedMessages.has(id)) return [];
                    const task = tasks.find((item) => item.id === id);
                    if (task) linkedMessages.add(task.id);
                    return task ? [task] : [];
                  }) : [];
                  return (
                    <article key={m.id} className={"chat-message " + m.role}>
                      <span className="message-role">{m.role === "user" ? "You" : messageRepo ? "Syntropic · " + messageRepo : "Syntropic"}</span>
                      <div className="message-body">
                        {meta.verification &&
                        typeof meta.verification === "object" &&
                        "exit_code" in meta.verification &&
                        meta.verification.exit_code === 0 ? (
                          <>
                            <p>✓ Independent acceptance passed</p>
                            <Json
                              value={meta.verification}
                              label="Verification receipt"
                            />
                            <details>
                              <summary>Agent observations</summary>
                              <Prose
                                text={String(meta.agent_summary || m.text)}
                              />
                            </details>
                          </>
                        ) : (
                          <Prose text={m.text} />
                        )}{" "}
                        {meta.sources ? (
                          <Json
                            value={meta.sources}
                            label="Sources and provenance"
                          />
                        ) : null}
                        {meta.tool_result ? (
                          <Structured value={meta.tool_result} />
                        ) : null}
                        {links.map(card)}
                      </div>
                    </article>
                  );
                })}
                {replyHere && (
                  <article className="pending-message" aria-live="polite" aria-label="Pending reply">
                    <p>{submission.text}</p>
                    <Prose text={live} />
                  </article>
                )}
              </div>
            )}
            {page==="Tasks"&&<TasksView all={tasks} loaded={!!s} busy={historyBusy} more={windowOffset!=null&&tasks.length<(s?.task_total??0)} loadMore={loadMoreTasks} onOpen={openTask} onNew={()=>newDraft("task")}/>}
            {page==="Models / Harnesses"&&<ModelsView snapshot={s} discover={async()=>{await api(token,"/api/models?refresh=1");await refresh();}} settings={()=>navigate("Settings")}/>}
            {page==="Knowledge"&&<KnowledgeView model={knowledge} snapshot={s} token={token} action={action} open={openTask}/>}
            {page === "Settings" && (
              <>
                <PageHeading label="Preferences" title="Settings" description="Make this workspace yours. Provider access and delivery permissions stay explicit."/>
                <Panel icon="sun" title="Display" description="Choose how Syntropic looks on this device."><AppearanceControl mode={theme.mode} change={theme.change}/></Panel>
                <section className="card preference-panel" aria-labelledby="workspace-preferences">
                <h2 id="workspace-preferences">Workspace preferences</h2>
                <p className="subtle">Changes here save immediately.</p>
                <label>
                  Default Ask routing
                  <select
                    value={s?.settings.routing || "auto"}
                    onChange={(e) =>
                      action("/api/settings", { routing: e.target.value })
                    }
                  >
                    {[
                      "auto",
                      "local-only",
                      "codex-chatgpt",
                      "claude-subscription",
                      "glm-coding-plan",
                      "dsh-local",
                    ].map((x) => (
                      <option key={x} value={x}>{runtimeName(x)}</option>
                    ))}
                  </select>
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={s?.settings.review_before_done || false}
                    onChange={(e) =>
                      action("/api/settings", {
                        review_before_done: e.target.checked,
                      })
                    }
                  />{" "}
                  Review verified changes before completion
                </label>
                <Button
                  onClick={async () => {
                    if ("Notification" in window)
                      await Notification.requestPermission();
                  }}
                >
                  Enable browser alerts
                </Button>
                </section>
                <details className="card settings-advanced">
                <summary>Providers, agents, and delivery</summary>
                <AgentSettings
                  value={s?.settings.orchestration}
                  inventory={s?.registry.providers || []}
                  runtimes={s?.registry.runtimes || []}
                  repositories={s?.resources.repositories || []}
                  save={(orchestration) => action("/api/settings", { orchestration })}
                  refreshModels={async () => { await api(token, "/api/models?refresh=1"); await refresh(); }}
                />
                </details>
                <details className="card">
                  <summary>Remote setup and configuration</summary>
                  <p>Private remote setup: <code>python3 ops.py remote</code>. Requires Tailscale Serve and token authentication.</p>
                  <Json value={s?.settings} label="Current settings" />
                </details>
                <Button
                  onClick={() => {
                    disconnect();
                  }}
                >
                  Sign out
                </Button>
              </>
            )}
          </main>
          {page === "Chat" && (
            <div className="composer-area">
              <form
                className="composer"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (canSend) void send();
                }}
              >
                {busy&&!replyHere&&<small role="status" className="pending-other">Another conversation is waiting for a reply. You can draft here in the meantime.</small>}
                <label className="sr-only" htmlFor="prompt">
                  Message
                </label>
                <textarea
                  id="prompt" ref={inputRef}
                  placeholder={intent === "ask" ? "Ask Syntropic…" : "Describe a task for the worker…"}
                  value={prompt}
                  maxLength={12000}
                  onChange={(e)=>{draftSerial.current++;draftByThread.current.set(conversation,e.target.value);setPrompt(e.target.value);}}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      if (canSend) e.currentTarget.form?.requestSubmit();
                    }
                  }}
                  required
                />
                {(intent==="task"||route!=="auto"||effortLabel)&&<div className="request-context" aria-label="Current request options">
                  {intent==="task"&&<span><Icon name="repo" size={12}/>{repo==="__project_alias__"?"Match project to request":repo||"No repository configured"}</span>}
                  <span><Icon name="models" size={12}/>{modelLabel}</span>{effortLabel&&<span><Icon name="pulse" size={12}/>{effortName(effortLabel)} effort{fast&&canFast?" · Fast":""}</span>}
                </div>}
                <div className="composer-footer">
                  <div className="intent-control" role="group" aria-label="Message intent">
                    <Button aria-pressed={intent === "ask"} disabled={busy} onClick={() => chooseIntent("ask")}>Ask</Button>
                    <Button aria-pressed={intent === "task"} disabled={busy} onClick={() => chooseIntent("task")}>Run task</Button>
                  </div>
                  {intent === "task" && <div className="task-choices">
                  <label className="composer-choice">
                    <span className="choice-label">Execution mode</span>
                    <select aria-label="Execution mode" value={workflow} onChange={(e) => {
                      const mode = e.target.value as keyof typeof workflowLabels;
                      setWorkflow(mode);
                      if (mode !== "single" && mode !== "team") setAdditionalRepos([]);
                      changeRuntime(mode === "local" ? "dsh-local" : "codex-chatgpt");
                    }}>
                      {Object.entries(workflowLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                    </select>
                  </label>
                  <label className="composer-choice">
                    <span className="choice-label">Repository</span>
                    <select aria-label="Repository" value={repo} onChange={(e) => {
                      const next = e.target.value;
                      setRepo(next);
                      setAdditionalRepos((selected) => next === "__project_alias__" ? [] : selected.filter((name) => name !== next));
                    }}>
                      <option value="__project_alias__">Match project</option>
                      {s?.resources.repositories.map((x) => <option key={x}>{x}</option>)}
                    </select>
                  </label>
                  {canAddProjects && (
                    <details className="project-picker" ref={projectPicker}
                      onBlur={(e) => {
                        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false;
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Escape" && e.currentTarget.open) {
                          e.preventDefault();
                          e.currentTarget.open = false;
                          e.currentTarget.querySelector("summary")?.focus();
                        }
                      }}>
                      <summary>{multiProjectRepos.length ? `${multiProjectRepos.length + 1} projects` : "Add projects"}</summary>
                      <fieldset className="model-panel project-panel">
                        <legend className="sr-only">Additional repositories</legend>
                        <div className="picker-identity"><small>Primary repository</small><strong>{repo}</strong></div>
                        <p>Each project gets its own patch and approvals.</p>
                        {repositories.filter((name) => name !== repo).map((name) => (
                          <label key={name}>
                            <input type="checkbox" checked={multiProjectRepos.includes(name)}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setAdditionalRepos((selected) => checked ? [...selected, name] : selected.filter((item) => item !== name));
                              }} />
                            {name}
                          </label>
                        ))}
                        {multiProjectRepos.length > 0 && [repo, ...multiProjectRepos].map((project) => (
                          <details key={project} className="project-options">
                            <summary>Configure {project}</summary>
                            <label>Wait for verified patch from
                              <select aria-label={`Upstream repository for ${project}`} value={projectDependencies[project] || ""} onChange={(e) => {
                                const upstream = e.target.value;
                                setProjectDependencies((current) => ({ ...current, [project]: upstream }));
                              }}>
                                <option value="">No dependency</option>
                                {[repo, ...multiProjectRepos].filter((upstream) => upstream !== project).map((upstream) =>
                                  <option key={upstream} value={upstream}>{upstream}</option>)}
                              </select>
                            </label>
                            <label>Agent instructions
                              <textarea aria-label={`Agent instructions for ${project}`} maxLength={2000}
                                value={projectInstructions[project] || ""} onChange={(e) => {
                                  const note = e.target.value;
                                  setProjectInstructions((current) => ({ ...current, [project]: note }));
                                }} />
                            </label>
                          </details>
                        ))}
                      </fieldset>
                    </details>
                  )}
                  </div>}
                  <details
                    className="model-picker"
                    onBlur={(e) => {
                      if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false;
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Escape" && e.currentTarget.open) {
                        e.preventDefault();
                        e.currentTarget.open = false;
                        e.currentTarget.querySelector("summary")?.focus();
                      }
                    }}
                  >
                    <summary aria-label="Model and effort" aria-describedby="model-identity" title={modelLabel}>
                      <Icon name="models" size={14}/><span>Model</span>
                    </summary>
                    <div className="model-panel" role="group" aria-label="Model and effort settings">
                      <div className="picker-identity"><small>Selected model</small><strong>{modelLabel}</strong></div>
                      <label className="model-field">Runtime
                        <select aria-label="Routing mode" value={route} onChange={(e) => changeRuntime(e.target.value)}>
                          {routes.map((id) => <option key={id} value={id}>{runtimeName(id)}</option>)}
                        </select>
                      </label>
                      {route.startsWith("provider:") ? (
                        <label className="model-field">Model
                          <select aria-label="Exact model ID" required value={model} onChange={(e) => { setModel(e.target.value); setEffort(""); setFast(false); }}>
                            <option value="">Choose model</option>
                            {provider?.models.map((m) => <option key={m.id}>{m.id}</option>)}
                          </select>
                        </label>
                      ) : supportsModelOverride && (
                        <label className="model-field">Model
                          <select aria-label="Model preset" value={customModel ? "__custom__" : model} onChange={(e) => {
                            const custom = e.target.value === "__custom__";
                            setCustomModel(custom);
                            setModel(custom ? "" : e.target.value);
                            setEffort("");
                            setFast(false);
                          }}>
                            <option value="">{configuredModel ? configuredModel + " (default)" : "Choose model"}</option>
                            {runtime?.models?.filter((id) => id !== configuredModel).map((id) => <option key={id}>{id}</option>)}
                            <option value="__custom__">Enter model ID…</option>
                          </select>
                        </label>
                      )}
                      {customModel && <label className="model-field">Exact model ID
                        <input value={model} onChange={(e) => { setModel(e.target.value); setEffort(""); setFast(false); }} maxLength={200} />
                      </label>}
                      {(availableEfforts.length > 0 || canFast) && effortControl()}
                      {runtime?.auto_compact_tokens && <small>Auto-compact up to {runtime.auto_compact_tokens / 1000}k tokens</small>}
                      {workflow === "team" && <small>Planner and Reviewer use their selections in Settings.</small>}
                    </div>
                  </details>
                  <span className="sr-only" id="model-identity">{modelLabel}</span>
                  {(availableEfforts.length > 0 || canFast) && (
                    <details className="model-picker effort-picker"
                      onBlur={(event) => {
                        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
                      }}
                      onKeyDown={(event) => {
                        if (event.key !== "Escape" || !event.currentTarget.open) return;
                        event.preventDefault();
                        event.currentTarget.open = false;
                        event.currentTarget.querySelector("summary")?.focus();
                      }}>
                      <summary aria-label="Quick effort" aria-describedby="current-effort" title={effortName(effortLabel)+" effort"}>
                        <Icon name="pulse" size={14}/><span>Effort</span>
                        <span id="current-effort" className="sr-only">{effortName(effortLabel)}{fast&&canFast?" · Fast mode on":""}</span>
                      </summary>
                      <div className="model-panel" role="group" aria-label="Quick effort settings">{effortControl()}</div>
                    </details>
                  )}
                  <Button
                    type={replyHere ? "button" : "submit"}
                    className="composer-send"
                    disabled={!replyHere && !canSend}
                    aria-label={replyHere ? "Stop waiting" : intent === "ask" ? "Send message" : "Queue task"}
                    title={replyHere ? "Stop waiting for this reply" : intent === "ask" ? "Send question" : "Queue task"}
                    aria-keyshortcuts={replyHere ? undefined : "Control+Enter Meta+Enter"}
                    onClick={replyHere ? (e) => {
                      e.preventDefault();
                      stopWaiting();
                    } : undefined}
                  >
                    {replyHere ? <span className="stop-glyph" aria-hidden="true" /> : (
                      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M12 19V5m-6 6 6-6 6 6" />
                      </svg>
                    )}
                  </Button>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>
      {searchOpen&&token&&<CommandMenu conversations={conversations} tasks={tasks} onPage={navigate} onChat={choose} onTask={openTask} close={()=>setSearchOpen(false)}/>}
      {!token && (
        <Modal title="Connect to Syntropic" error={notice}>
          <form className="connect-form"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                const serviceToken = entry.trim();
                await api(serviceToken, "/api/state");
                sessionStorage.setItem("pawToken", serviceToken);
                setError("");
                setToken(serviceToken);
                setEntry("");
              } catch (e) {
                setError(String(e));
              }
            }}
          >
            <p className="subtle">Paste the token printed when you start Syntropic, or choose its local <code>state/token</code> file.</p>
            <label>
              Service token
              <input
                type="password"
                autoFocus
                autoComplete="off"
                value={entry}
                onChange={(e) => setEntry(e.target.value)}
              />
            </label>
            <label>
              Choose local token file
              <input
                type="file"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f && f.size < 1000) setEntry((await f.text()).trim());
                }}
              />
            </label>
            <Button type="submit" variant="primary" disabled={!entry.trim()}>Connect workspace</Button>
          </form>
        </Modal>
      )}
      {task && <TaskInspector key={task.id+":"+task.revision} task={task} related={relatedTasks} token={token} error={notice} action={action}
        open={openTask} onConversation={()=>{choose(task.conversation);setSelected(null);}} close={()=>{setError("");setSelected(null);}}/>}
      {notifications && <Notifications snapshot={s} unread={unread} error={notice} close={()=>{setError("");setNotifications(false);}} open={openTask} mark={()=>action("/api/notifications/seen",{})}/>}
    </>
  );
}
function WorkspaceRoot(){
  const [session,setSession]=useState({version:0,reason:""});
  return <App key={session.version} authNotice={session.reason} disconnect={(reason="")=>{
    sessionStorage.removeItem("pawToken");localStorage.removeItem("pawConversation");setSession(old=>({version:old.version+1,reason}));
  }}/>;
}
createRoot(document.getElementById("root")!).render(<WorkspaceRoot />);
