import { EffortControl, effortName } from "./EffortControl";
import { AgentActivity } from "./AgentActivity";
import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { Button } from "./vendor/Button";
import { api, stream, type Task, type Snapshot } from "./api";
import { Prose, Json, Structured } from "./renderers";
import {
  SettingsView,
  type ConfigurationSection,
} from "./features/SettingsView";
import { QuickNav } from "./components/QuickNav";
import { RequestContext } from "./components/RequestContext";
import { useConversationDrafts } from "./composerDrafts";
import { useConfigurationDraft } from "./configurationDraft";
import { observeInbox } from "./notifications";
import { useBrowserNotifications } from "./browserNotifications";
import { ComposerPicker } from "./components/ComposerPicker";

import { useAppearance } from "./components/Appearance";
import { Icon, Modal, TaskCard } from "./components/System";
import { Topbar, Sidebar, type Page } from "./components/WorkspaceShell";
import { CommandMenu } from "./components/CommandMenu";
import { ChatWelcome } from "./features/ChatWelcome";
import { pageAt, pushView } from "./navigation";
import {
  TasksView,
  needsAttention,
  useTaskFilters,
} from "./features/TasksView";
import { ModelsView } from "./features/ModelsView";
import { KnowledgeView, useKnowledge } from "./features/KnowledgeView";
import { TaskInspector } from "./features/TaskInspector";
import { Notifications } from "./features/Notifications";
import { ApiError } from "./api";
import "./tokens.css";
import "./style.css";
import "./workspace.css";
const workflowLabels = {
  single: "Single Agent",
  team: "Agent Team",
  local: "Local Agent (DSH)",
  answer: "Background answer",
};

function App({
  disconnect,
  authNotice,
}: {
  disconnect: (reason?: string) => void;
  authNotice: string;
}) {
  const theme = useAppearance(),
    [searchOpen, setSearchOpen] = useState(false);
  const [settingsEntry, setSettingsEntry] =
    useState<ConfigurationSection | null>(null);
  const [historyBusy, setHistoryBusy] = useState(false),
    [nextOffset, setNextOffset] = useState<number | null | undefined>(
      undefined,
    );
  const navigationSerial = useRef(0),
    historySerial = useRef(0);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [submission, setSubmission] = useState<{
    owner: string;
    text: string;
  } | null>(null);
  const [token, setToken] = useState(sessionStorage.getItem("pawToken") || ""),
    [entry, setEntry] = useState(""),
    [s, setS] = useState<Snapshot | null>(null),
    [conversation, setConversation] = useState(
      localStorage.getItem("pawConversation") || "",
    ),
    [page, setPage] = useState<Page>(() => pageAt(window.location.hash)),
    [selected, setSelected] = useState<string | null>(null),
    [error, setError] = useState(authNotice),
    [connectionError, setConnectionError] = useState(""),
    [busy, setBusy] = useState(false),
    [live, setLive] = useState(""),
    [drawer, setDrawer] = useState(false),
    [notifications, setNotifications] = useState(false),
    [activityPreference, setShowActivity] = useState<boolean | null>(null),
    [history, setHistory] = useState<Task[]>([]),
    [olderConversations, setOlderConversations] = useState<
      Snapshot["conversations"]
    >([]);
  const configurationEditor = useConfigurationDraft(
    s?.settings.orchestration,
    s?.settings.orchestration_revision,
  );
  const drafts = useConversationDrafts(conversation);
  const {
    prompt,
    route,
    intent,
    workflow,
    model,
    customModel,
    effort,
    fast,
    repo,
    additionalRepos,
    projectDependencies,
    projectInstructions,
    revision,
  } = drafts.active();
  const setPrompt = drafts.field("prompt"),
    setRoute = drafts.field("route"),
    setIntent = drafts.field("intent"),
    setWorkflow = drafts.field("workflow"),
    setModel = drafts.field("model"),
    setCustomModel = drafts.field("customModel"),
    setEffort = drafts.field("effort"),
    setFast = drafts.field("fast"),
    setRepo = drafts.field("repo"),
    setAdditionalRepos = drafts.field("additionalRepos"),
    setProjectDependencies = drafts.field("projectDependencies"),
    setProjectInstructions = drafts.field("projectInstructions"),
    setRevision = drafts.field("revision");
  const browserAlerts = useBrowserNotifications(!!token);
  const viewScope = useRef({ token, conversation, selected, page });
  viewScope.current = { token, conversation, selected, page };
  const sameRequest = (owner: typeof viewScope.current) => {
    const now = viewScope.current;
    return (
      owner.token === now.token &&
      owner.conversation === now.conversation &&
      owner.selected === now.selected
    );
  };
  const showActivity =
    activityPreference ??
    (Boolean(conversation) && window.matchMedia("(min-width: 1080px)").matches);
  const knowledge = useKnowledge(page === "Knowledge", token),
    taskFilters = useTaskFilters();
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawer(false);
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === "k" &&
        viewScope.current.token &&
        !document.querySelector("dialog[open]")
      ) {
        e.preventDefault();
        setDrawer(false);
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, []);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const drawerToggle = useRef<HTMLButtonElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  // The inspector remounts on revision changes. Keep this one-shot keyboard
  // intent outside it, but never carry it across a different task or token.
  const evidenceFocus = useRef<string | null>(null);
  useLayoutEffect(() => {
    evidenceFocus.current = null;
  }, [selected, token]);
  useLayoutEffect(() => {
    mainRef.current?.scrollTo(0, 0);
  }, [page]);
  useEffect(() => {
    function travel() {
      const next = pageAt(window.location.hash);
      if (next === viewScope.current.page) return;
      navigationSerial.current++;
      setSearchOpen(false);
      setDrawer(false);
      setSelected(null);
      setNotifications(false);
      setError("");
      setSettingsEntry(null);
      setPage(next);
      requestAnimationFrame(() => mainRef.current?.focus());
    }
    window.addEventListener("popstate", travel);
    window.addEventListener("hashchange", travel);
    return () => {
      window.removeEventListener("popstate", travel);
      window.removeEventListener("hashchange", travel);
    };
  }, []);
  function show(page: Page) {
    pushView(page);
    setPage(page);
  }
  const focusMainAfterMenu = useRef(false);
  const drawerClose = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!drawer) return;
    const workspace = workspaceRef.current;
    if (workspace) workspace.inert = true;
    drawerClose.current?.focus();
    const desktop = window.matchMedia("(min-width: 960px)");
    const closeOnResize = () => {
      if (desktop.matches) setDrawer(false);
    };
    desktop.addEventListener("change", closeOnResize);
    return () => {
      desktop.removeEventListener("change", closeOnResize);
      if (workspace) workspace.inert = false;
      requestAnimationFrame(() => {
        const target = focusMainAfterMenu.current
          ? mainRef.current
          : drawerToggle.current;
        focusMainAfterMenu.current = false;
        target?.focus();
      });
    };
  }, [drawer]);
  const lastNotification = useRef<number | null>(null);
  const latest = useRef(0);
  async function refresh() {
    const owner = { token, conversation, selected, page };
    if (!token || !sameRequest(owner)) return;
    const n = ++latest.current;
    try {
      const data = await api<Snapshot>(
        token,
        "/api/state?conversation=" +
          encodeURIComponent(conversation) +
          (selected ? "&task=" + encodeURIComponent(selected) : ""),
      );
      if (n === latest.current && sameRequest(owner)) {
        lastNotification.current = observeInbox(
          lastNotification.current,
          data.notifications,
          data.settings.notifications &&
            browserAlerts.current.current === "granted",
          (item) => {
            new Notification("Syntropic", {
              body: item.text,
              tag: String(item.id),
            });
          },
        );
        setS((previous) =>
          previous &&
          (previous.registry.observed_at || 0) >
            (data.registry.observed_at || 0)
            ? { ...data, registry: previous.registry }
            : data,
        );
        // Fill only a previously unselected draft. Never silently replace an explicit
        // destination when a repository is removed from the service inventory.
        if (
          !drafts.book.read(owner.conversation).repo &&
          data.resources.repositories.length
        )
          drafts.book.update(owner.conversation, {
            repo: data.resources.repositories[0],
          });
        setConnectionError("");
        return true;
      }
    } catch (e) {
      if (n !== latest.current || !sameRequest(owner)) return;
      if (e instanceof ApiError && e.status === 401) {
        disconnect(
          "Your session expired. Reconnect with your current service token.",
        );
        return;
      }
      setConnectionError("Could not refresh the workspace. Reconnecting…");
    }
  }
  useEffect(() => {
    let stopped = false,
      id: number | undefined;
    async function poll() {
      await refresh();
      if (!stopped) id = window.setTimeout(poll, 2500);
    }
    void poll();
    return () => {
      stopped = true;
      window.clearTimeout(id);
      latest.current++;
    };
  }, [token, conversation, selected]);
  async function refreshInventory() {
    const owner = viewScope.current.token;
    let registry = await api<Snapshot["registry"]>(
      token,
      "/api/models?refresh=1",
    );
    if (!Array.isArray(registry?.runtimes)) {
      // Compatible older endpoints may acknowledge discovery without returning the inventory.
      registry = (await api<Snapshot>(token, "/api/state")).registry;
      if (!Array.isArray(registry?.runtimes))
        throw Error("The workspace did not return a current model inventory.");
    }
    if (owner === viewScope.current.token)
      setS((current) => (current ? { ...current, registry } : current));
  }
  function navigate(next: Page) {
    setSettingsEntry(null);
    navigationSerial.current++;
    if (drawer) focusMainAfterMenu.current = true;
    setDrawer(false);
    show(next);
  }
  function openConfiguration(section: ConfigurationSection) {
    navigate("Settings");
    setSettingsEntry(section);
  }
  function choose(id: string) {
    navigationSerial.current++;
    drafts.choose(id);
    const primary = s?.resources.repositories[0];
    if (!drafts.book.read(id).repo && primary)
      drafts.book.update(id, { repo: primary });
    setConversation(id);
    if (drawer) focusMainAfterMenu.current = true;
    localStorage.setItem("pawConversation", id);
    show("Chat");
    setDrawer(false);
  }
  async function action(path: string, data: unknown, onConflict?: () => void) {
    const owner = { ...viewScope.current };
    setError("");
    try {
      const out = await api<unknown>(token, path, data);
      await refresh();
      return out;
    } catch (e) {
      if (sameRequest(owner) && owner.page === viewScope.current.page) {
        if (e instanceof ApiError && e.status === 409 && onConflict) {
          onConflict();
          return;
        }
        setError(e instanceof Error ? e.message : String(e));
      }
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
  const attention = active.filter(needsAttention);
  const conversations = [
    ...(s?.conversations || []),
    ...olderConversations.filter(
      (c) => !s?.conversations.some((x) => x.id === c.id),
    ),
  ];
  const unread = s
    ? (s.notification_unread_total ??
      s.notifications.filter((n) => n.seen === 0 || n.seen === false).length)
    : undefined;
  const windowOffset =
    nextOffset === undefined
      ? s?.task_next_offset === undefined
        ? s && s.task_total > 100
          ? 100
          : null
        : s.task_next_offset
      : nextOffset;
  const revisionTarget =
    revision?.conversation === conversation ? revision : null;
  const revisionCurrent = revisionTarget
    ? tasks.find((t) => t.id === revisionTarget.id)
    : undefined;
  const revisionFresh =
    !!revisionTarget &&
    revisionCurrent?.status === "triage" &&
    revisionCurrent.revision === revisionTarget.revision;
  function enterTaskThread(t: Task) {
    choose(t.conversation);
    setSelected(null);
    if (t.status === "triage") {
      chooseIntent("task");
      setAdditionalRepos([]);
      if (t.repo) setRepo(t.repo);
      setRevision({
        id: t.id,
        conversation: t.conversation,
        repo: t.repo || "",
        title: t.title,
        revision: t.revision,
        workflow: t.route.workflow || "single",
      });
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }
  function openTask(id: string) {
    navigationSerial.current++;
    setSelected(id);
    setDrawer(false);
    setError("");
  }
  const notice = error || connectionError;
  function card(t: Task) {
    return <TaskCard key={t.id} task={t} onOpen={openTask} />;
  }
  const pendingReply = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      pendingReply.current?.abort();
      historySerial.current++;
    },
    [],
  );
  function stopWaiting() {
    pendingReply.current?.abort();
    pendingReply.current = null;
    setBusy(false);
    setSubmission(null);
    setLive("");
    setError("Stopped waiting. Check Chat or Tasks before sending again.");
    void refresh();
  }

  async function send() {
    if (!canSend || pendingReply.current) return;
    const controller = new AbortController(),
      dispatch = navigationSerial.current;
    const submitted = drafts.active(),
      source = conversation;
    pendingReply.current = controller;
    setBusy(true);
    setSubmission({ owner: source, text: submitted.prompt });
    setLive(
      multiProjectRepos.length
        ? "Creating repository tasks…"
        : "Selecting a compatible runtime…",
    );
    projectPicker.current?.removeAttribute("open");
    setError("");
    const selectedProjects =
      intent === "task" && multiProjectRepos.length
        ? [repo, ...multiProjectRepos]
        : undefined;
    let received = false,
      output = "";
    try {
      await stream(
        token,
        {
          text: prompt,
          conversation: conversation || null,
          ...(revisionTarget
            ? {
                task_id: revisionTarget.id,
                expected_revision: revisionTarget.revision,
                repo: revisionTarget.repo,
                workflow: revisionTarget.workflow,
              }
            : {
                repo: intent === "ask" ? "" : repo,
                projects: selectedProjects,
                project_dependencies:
                  selectedProjects &&
                  Object.fromEntries(
                    Object.entries(projectDependencies).filter(
                      ([project, upstream]) =>
                        selectedProjects.includes(project) &&
                        selectedProjects.includes(upstream),
                    ),
                  ),
                project_instructions:
                  selectedProjects &&
                  Object.fromEntries(
                    Object.entries(projectInstructions).filter(
                      ([project, note]) =>
                        selectedProjects.includes(project) && note.trim(),
                    ),
                  ),
                workflow: intent === "ask" ? "ask" : workflow,
                override: model ? route + "|" + model : route,
                reasoning_effort: selectedEffort || undefined,
                fast_mode: canFast && fast,
              }),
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
            const stillHere =
              dispatch === navigationSerial.current &&
              viewScope.current.page === "Chat" &&
              source === viewScope.current.conversation;
            drafts.settle(source, e.data.conversation, submitted, stillHere);
            if (stillHere) choose(e.data.conversation);
          }
        },
        controller.signal,
      );
      if (!received)
        throw Error(
          "Connection closed before final result. Check history before retrying.",
        );
    } catch (e) {
      if (
        pendingReply.current === controller &&
        dispatch === navigationSerial.current
      )
        setError(String(e));
    } finally {
      if (pendingReply.current === controller) {
        pendingReply.current = null;
        setBusy(false);
        setSubmission(null);
        setLive("");
        await refresh();
      }
    }
  }
  const linkedMessages = new Set<string>();
  function newDraft(kind: "ask" | "task", example?: string) {
    choose("");
    const blank = drafts.active();
    // Revisit this anonymous composer's own draft, never a named chat's scope.
    if (example || !blank.prompt.trim()) chooseIntent(kind);
    if (example && !blank.prompt.trim()) setPrompt(example);
    requestAnimationFrame(() => inputRef.current?.focus());
  }
  async function loadMoreTasks() {
    if (windowOffset == null || historyBusy) return;
    const serial = ++historySerial.current;
    setHistoryBusy(true);
    setError("");
    try {
      const page = await api<Snapshot>(
        token,
        "/api/state?offset=" + windowOffset,
      );
      if (serial !== historySerial.current) return;
      setHistory((old) => [
        ...new Map([...old, ...page.tasks].map((t) => [t.id, t])).values(),
      ]);
      setNextOffset(
        page.task_next_offset === undefined
          ? windowOffset + 100 < page.task_total
            ? windowOffset + 100
            : null
          : page.task_next_offset,
      );
    } catch (e) {
      if (serial === historySerial.current) setError(String(e));
    } finally {
      if (serial === historySerial.current) setHistoryBusy(false);
    }
  }
  const relatedTasks = task
    ? tasks.filter(
        (t) =>
          t.parent_id === task.id ||
          task.dependencies.includes(t.id) ||
          task.route.upstream_task === t.id,
      )
    : [];
  const activityOpen = page === "Chat" && showActivity;
  const replyHere = busy && submission?.owner === conversation;
  const chatStart =
    page === "Chat" && !conversation && !replyHere && !activityOpen;
  const chatMessages =
    s?.conversation === conversation ? (s?.messages ?? []) : [];
  const nativeRoutes = [
    "codex-chatgpt",
    "claude-subscription",
    "glm-coding-plan",
  ];
  const providers = (s?.registry.providers || [])
    .filter((p) => p.enabled)
    .map((p) => "provider:" + p.id);
  const routes =
    intent === "ask"
      ? [
          "auto",
          "local-only",
          ...(s?.registry.runtimes
            .filter((r) => ["ollama", "lmstudio"].includes(r.harness))
            .map((r) => r.id) || []),
          ...nativeRoutes,
          ...providers,
        ]
      : workflow === "local"
        ? ["dsh-local"]
        : [...nativeRoutes, ...(workflow === "answer" ? providers : [])];
  const provider = s?.registry.providers?.find(
    (p) => "provider:" + p.id === route,
  );
  const supportsModelOverride = nativeRoutes.includes(route);
  const runtime = s?.registry.runtimes.find((item) => item.id === route);
  const configuredModel =
    runtime?.default_model !== undefined
      ? runtime.default_model || ""
      : runtime?.models?.[0] || runtime?.model || "";
  const chooseModel =
    !model &&
    (route.startsWith("provider:") ||
      (supportsModelOverride && !configuredModel));
  const activeModel = model || configuredModel;
  const providerSettings =
    provider && s?.settings.orchestration?.providers[provider.id];
  const providerEfforts =
    providerSettings?.type === "openai" ||
    (providerSettings?.type === "openai-compatible" &&
      providerSettings.reasoning_parameter === "reasoning_effort")
      ? providerSettings.reasoning_efforts_by_model?.[model]
      : undefined;
  const availableEfforts =
    runtime?.reasoning_efforts_by_model?.[activeModel] || providerEfforts || [];
  const selectedEffort = availableEfforts.includes(effort) ? effort : "";
  const workerRole = s?.settings.orchestration?.roles.worker;
  const savedEffort =
    workerRole?.runtime === route && workerRole.model === activeModel
      ? workerRole.reasoning_effort
      : undefined;
  const defaultEffort =
    savedEffort ||
    (activeModel === configuredModel ? runtime?.reasoning_effort : undefined) ||
    runtime?.default_efforts_by_model?.[activeModel];
  const effortLabel =
    selectedEffort ||
    (defaultEffort && availableEfforts.includes(defaultEffort)
      ? defaultEffort
      : "");
  const canFast = !!runtime?.fast_models?.includes(activeModel);
  const effortControl = () => (
    <EffortControl
      levels={availableEfforts}
      value={effortLabel}
      hasDefault={!defaultEffort || !availableEfforts.includes(defaultEffort)}
      fast={fast && canFast}
      canFast={canFast}
      onChange={setEffort}
      onFast={setFast}
    />
  );
  const modelLabel =
    model ||
    configuredModel ||
    (chooseModel
      ? "Choose model"
      : route === "auto"
        ? "Auto model"
        : route === "local-only"
          ? "Local only"
          : "Model");
  function changeRuntime(next: string) {
    setRoute(next);
    setModel("");
    setCustomModel(false);
    setEffort("");
    setFast(false);
  }
  function chooseIntent(next: "ask" | "task") {
    setIntent(next);
    changeRuntime(
      next === "ask"
        ? "auto"
        : drafts.active().workflow === "local"
          ? "dsh-local"
          : "codex-chatgpt",
    );
  }
  const runtimeName = (id: string) =>
    s?.registry.runtimes.find((runtime) => runtime.id === id)?.name ||
    s?.registry.providers?.find((p) => "provider:" + p.id === id)?.name ||
    (
      {
        auto: "Automatic routing",
        "local-only": "Local only",
        "codex-chatgpt": "Codex CLI",
      } as Record<string, string>
    )[id] ||
    id;
  const repositories = s?.resources.repositories ?? [];
  const projectPicker = useRef<HTMLDetailsElement>(null);
  const canAddProjects =
    (workflow === "single" || workflow === "team") &&
    repositories.includes(repo) &&
    repositories.length > 1;
  const multiProjectRepos = canAddProjects
    ? repositories.filter(
        (name) => name !== repo && additionalRepos.includes(name),
      )
    : [];
  const absentPrimary =
    intent === "task" &&
    !!repo &&
    repo !== "__project_alias__" &&
    !repositories.includes(repo);
  const absentExtras =
    intent === "task"
      ? additionalRepos.filter((name) => !repositories.includes(name))
      : [];
  const badRoute =
    !routes.includes(route) ||
    (route.startsWith("provider:") &&
      (!provider?.enabled || provider.available === false)) ||
    (!!runtime && runtime.available === false);
  const badModel =
    !!model &&
    !customModel &&
    ((supportsModelOverride &&
      !!runtime &&
      ![configuredModel, ...(runtime.models || [])].includes(model)) ||
      (!!provider && !provider.models.some((item) => item.id === model)));
  const badEffort = !!effort && !availableEfforts.includes(effort),
    badFast = fast && !canFast;
  const scopeIssue =
    !s || revisionTarget
      ? ""
      : absentPrimary
        ? `Repository ${repo} is no longer available. Choose a current repository before queuing.`
        : absentExtras.length
          ? `Selected repositories are no longer available: ${absentExtras.join(", ")}. Review the remaining scope before queuing.`
          : badRoute
            ? `Runtime ${runtimeName(route)} is no longer available. Choose a current runtime in Model options.`
            : badModel
              ? `Model ${model} is no longer available. Choose a current model in Model options.`
              : badEffort || badFast
                ? "The selected reasoning or speed option is no longer supported. Review your model options before sending."
                : "";
  const canSend = Boolean(
    s &&
    s.conversation === conversation &&
    !scopeIssue &&
    !busy &&
    prompt.trim() &&
    (revisionTarget
      ? revisionFresh
      : !chooseModel && (intent === "ask" || repo)),
  );
  return (
    <>
      {token && !drawer && (
        <a
          className="skip-content"
          href="#main"
          onClick={(e) => {
            e.preventDefault();
            mainRef.current?.focus();
          }}
        >
          Skip to workspace content
        </a>
      )}
      <div className={drawer ? "shell sidebar-open" : "shell"}>
        <Sidebar
          drawer={drawer}
          closeRef={drawerClose}
          onClose={() => setDrawer(false)}
          page={page}
          navigate={navigate}
          onNew={() => newDraft("ask")}
          attention={attention}
          allAttention={() => {
            taskFilters.filterBy("attention");
            taskFilters.edit("");
            navigate("Tasks");
          }}
          openTask={openTask}
          conversations={conversations}
          choose={choose}
          active={conversation}
          loading={!s}
          more={
            s && s.conversation_total > conversations.length ? (
              <Button
                onClick={async () => {
                  try {
                    const older = await api<Snapshot["conversations"]>(
                      token,
                      "/api/conversations?offset=" + conversations.length,
                    );
                    setOlderConversations((old) => [
                      ...new Map(
                        [...old, ...older].map((c) => [c.id, c]),
                      ).values(),
                    ]);
                  } catch (e) {
                    setError(String(e));
                  }
                }}
              >
                Older conversations
              </Button>
            ) : null
          }
        />
        <div
          className={[
            "workspace",
            activityOpen && "activity-open",
            chatStart && "chat-start",
          ]
            .filter(Boolean)
            .join(" ")}
          ref={workspaceRef}
        >
          <Topbar
            toggleRef={drawerToggle}
            drawer={drawer}
            toggle={() => setDrawer(!drawer)}
            page={page}
            conversationTitle={
              conversation
                ? conversations.find((c) => c.id === conversation)?.title ||
                  "Conversation"
                : "New conversation"
            }
            worker={connectionError ? undefined : s?.worker.online}
            showActivity={showActivity}
            onActivity={() => setShowActivity(!showActivity)}
            onSearch={() => setSearchOpen(true)}
            unread={unread}
            onInbox={() => setNotifications(true)}
          />
          {notice && token && !task && !notifications && (
            <p role="alert" className="notice">
              {notice}
            </p>
          )}
          <main
            id="main"
            ref={mainRef}
            tabIndex={-1}
            className={
              page === "Chat"
                ? "chat-main"
                : page === "Tasks"
                  ? "tasks-main"
                  : "settings-main"
            }
          >
            {page === "Chat" && showActivity && (
              <AgentActivity
                tasks={tasks.filter(
                  (task) => task.conversation === conversation,
                )}
                calls={
                  s?.conversation === conversation ? (s?.agent_calls ?? []) : []
                }
                messages={
                  s?.conversation === conversation ? (s?.messages ?? []) : []
                }
                busy={replyHere}
                openTask={openTask}
              />
            )}
            {page === "Chat" && (
              <div className="chat-stream">
                {!conversation && !replyHere && (
                  <ChatWelcome intent={intent} start={newDraft} />
                )}
                {chatMessages.map((m) => {
                  let meta: Record<string, unknown> = {};
                  try {
                    meta = JSON.parse(m.meta || "{}");
                  } catch {}
                  if (meta.project_request === true) return null;
                  const messageRepo = m.task_id
                    ? tasks.find(
                        (task) =>
                          task.id === m.task_id && task.route.multi_project,
                      )?.repo
                    : undefined;
                  const candidates = Array.isArray(meta.task_ids)
                    ? meta.task_ids
                    : [m.task_id];
                  const links =
                    m.role === "assistant"
                      ? candidates.flatMap((id) => {
                          if (typeof id !== "string" || linkedMessages.has(id))
                            return [];
                          const task = tasks.find((item) => item.id === id);
                          if (task) linkedMessages.add(task.id);
                          return task ? [task] : [];
                        })
                      : [];
                  return (
                    <article key={m.id} className={"chat-message " + m.role}>
                      <span className="message-role">
                        {m.role === "user"
                          ? "You"
                          : messageRepo
                            ? "Syntropic · " + messageRepo
                            : "Syntropic"}
                      </span>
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
                  <article
                    className="pending-message"
                    aria-live="polite"
                    aria-label="Pending reply"
                  >
                    <p>{submission.text}</p>
                    <Prose text={live} />
                  </article>
                )}
              </div>
            )}
            {page === "Tasks" && (
              <TasksView
                filters={taskFilters}
                all={tasks}
                loaded={!!s}
                busy={historyBusy}
                more={
                  windowOffset != null && tasks.length < (s?.task_total ?? 0)
                }
                loadMore={loadMoreTasks}
                onOpen={openTask}
                onNew={() => newDraft("task")}
              />
            )}
            {page === "Models / Harnesses" && (
              <ModelsView
                snapshot={s}
                discover={refreshInventory}
                settings={() => openConfiguration("providers")}
              />
            )}
            {page === "Knowledge" && (
              <KnowledgeView
                model={knowledge}
                snapshot={s}
                token={token}
                action={action}
                open={openTask}
              />
            )}
            {page === "Settings" && (
              <SettingsView
                editor={configurationEditor}
                reload={() => void refresh()}
                browserAlerts={browserAlerts}
                entry={settingsEntry}
                snapshot={s}
                theme={theme}
                discover={refreshInventory}
                action={action}
                runtimeName={runtimeName}
                disconnect={() => disconnect()}
              />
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
                {busy && !replyHere && (
                  <small role="status" className="pending-other">
                    Another conversation is waiting for a reply. You can draft
                    here in the meantime.
                  </small>
                )}
                <label className="sr-only" htmlFor="prompt">
                  Message
                </label>
                <textarea
                  id="prompt"
                  ref={inputRef}
                  placeholder={
                    intent === "ask"
                      ? "Ask Syntropic…"
                      : "Describe a task for the worker…"
                  }
                  value={prompt}
                  maxLength={12000}
                  onChange={(e) => {
                    setPrompt(e.target.value);
                  }}
                  onKeyDown={(e) => {
                    if (
                      e.key === "Enter" &&
                      (e.metaKey || e.ctrlKey) &&
                      !e.nativeEvent.isComposing
                    ) {
                      e.preventDefault();
                      if (canSend) e.currentTarget.form?.requestSubmit();
                    }
                  }}
                  required
                />
                {s && s.conversation !== conversation && (
                  <p role="status" className="subtle">
                    Checking the current conversation and request scope…
                  </p>
                )}
                {revisionTarget && s?.conversation === conversation && (
                  <section
                    className="revision-context"
                    aria-label="Revision target"
                  >
                    <span className="icon-tile">
                      <Icon name="branch" />
                    </span>
                    <div>
                      <small>
                        Revising task · {revisionTarget.repo} · revision{" "}
                        {revisionTarget.revision}
                      </small>
                      <strong>{revisionTarget.title}</strong>
                      <small>
                        {revisionFresh
                          ? "This updates the existing task and keeps its route and worktree."
                          : "The task changed. Open its current state before submitting."}
                      </small>
                    </div>
                    <Button
                      variant="outline"
                      disabled={busy}
                      size="sm"
                      onClick={() => setRevision(null)}
                    >
                      Leave revision
                    </Button>
                  </section>
                )}
                {!revisionTarget && (
                  <RequestContext
                    intent={intent}
                    projects={
                      repo === "__project_alias__"
                        ? ["Match project to request"]
                        : [repo, ...multiProjectRepos].filter(Boolean)
                    }
                    route={route}
                    model={modelLabel}
                    effort={effortLabel ? effortName(effortLabel) : undefined}
                    fast={fast && canFast}
                  />
                )}
                {scopeIssue && (
                  <section role="status" className="scope-warning">
                    <p>{scopeIssue}</p>
                    {absentExtras.length > 0 && (
                      <Button
                        variant="outline"
                        onClick={() =>
                          setAdditionalRepos((current) =>
                            current.filter(
                              (name) => !absentExtras.includes(name),
                            ),
                          )
                        }
                      >
                        Remove unavailable repositories
                      </Button>
                    )}
                    {(badEffort || badFast) && (
                      <Button
                        variant="outline"
                        onClick={() => {
                          if (badEffort) setEffort("");
                          if (badFast) setFast(false);
                        }}
                      >
                        Clear unavailable options
                      </Button>
                    )}
                  </section>
                )}
                <div className="composer-footer">
                  {!revisionTarget && (
                    <>
                      <div
                        className="intent-control"
                        role="group"
                        aria-label="Message intent"
                      >
                        <Button
                          aria-pressed={intent === "ask"}
                          disabled={busy}
                          onClick={() => chooseIntent("ask")}
                        >
                          Ask
                        </Button>
                        <Button
                          aria-pressed={intent === "task"}
                          disabled={busy}
                          onClick={() => chooseIntent("task")}
                        >
                          Run task
                        </Button>
                      </div>
                      {intent === "task" && (
                        <div className="task-choices">
                          <label className="composer-choice">
                            <span className="choice-label">Execution mode</span>
                            <select
                              aria-label="Execution mode"
                              value={workflow}
                              onChange={(e) => {
                                const mode = e.target
                                  .value as keyof typeof workflowLabels;
                                setWorkflow(mode);
                                if (mode !== "single" && mode !== "team")
                                  setAdditionalRepos([]);
                                changeRuntime(
                                  mode === "local"
                                    ? "dsh-local"
                                    : "codex-chatgpt",
                                );
                              }}
                            >
                              {Object.entries(workflowLabels).map(
                                ([id, label]) => (
                                  <option key={id} value={id}>
                                    {label}
                                  </option>
                                ),
                              )}
                            </select>
                          </label>
                          <label className="composer-choice">
                            <span className="choice-label">Repository</span>
                            <select
                              aria-label="Repository"
                              value={repo}
                              onChange={(e) => {
                                const next = e.target.value;
                                setRepo(next);
                                setAdditionalRepos((selected) =>
                                  next === "__project_alias__"
                                    ? []
                                    : selected.filter((name) => name !== next),
                                );
                              }}
                            >
                              {absentPrimary && (
                                <option disabled value={repo}>
                                  {repo} (unavailable)
                                </option>
                              )}
                              <option value="__project_alias__">
                                Match project
                              </option>
                              {s?.resources.repositories.map((x) => (
                                <option key={x}>{x}</option>
                              ))}
                            </select>
                          </label>
                          {canAddProjects && (
                            <ComposerPicker
                              className="project-picker"
                              detailsRef={projectPicker}
                              title="Project options"
                              summary={
                                multiProjectRepos.length
                                  ? multiProjectRepos.length + 1 + " projects"
                                  : "Add projects"
                              }
                            >
                              <fieldset className="model-panel project-panel">
                                <legend className="sr-only">
                                  Additional repositories
                                </legend>
                                <div className="picker-identity">
                                  <small>Primary repository</small>
                                  <strong>{repo}</strong>
                                </div>
                                <p>
                                  Each project gets its own patch and approvals.
                                </p>
                                {repositories
                                  .filter((name) => name !== repo)
                                  .map((name) => (
                                    <label key={name}>
                                      <input
                                        type="checkbox"
                                        checked={multiProjectRepos.includes(
                                          name,
                                        )}
                                        onChange={(e) => {
                                          const checked = e.target.checked;
                                          setAdditionalRepos((selected) =>
                                            checked
                                              ? [...selected, name]
                                              : selected.filter(
                                                  (item) => item !== name,
                                                ),
                                          );
                                        }}
                                      />
                                      {name}
                                    </label>
                                  ))}
                                {multiProjectRepos.length > 0 &&
                                  [repo, ...multiProjectRepos].map(
                                    (project) => (
                                      <details
                                        key={project}
                                        className="project-options"
                                      >
                                        <summary>Configure {project}</summary>
                                        <label>
                                          Wait for verified patch from
                                          <select
                                            aria-label={`Upstream repository for ${project}`}
                                            value={
                                              projectDependencies[project] || ""
                                            }
                                            onChange={(e) => {
                                              const upstream = e.target.value;
                                              setProjectDependencies(
                                                (current) => ({
                                                  ...current,
                                                  [project]: upstream,
                                                }),
                                              );
                                            }}
                                          >
                                            <option value="">
                                              No dependency
                                            </option>
                                            {[repo, ...multiProjectRepos]
                                              .filter(
                                                (upstream) =>
                                                  upstream !== project,
                                              )
                                              .map((upstream) => (
                                                <option
                                                  key={upstream}
                                                  value={upstream}
                                                >
                                                  {upstream}
                                                </option>
                                              ))}
                                          </select>
                                        </label>
                                        <label>
                                          Agent instructions
                                          <textarea
                                            aria-label={`Agent instructions for ${project}`}
                                            maxLength={2000}
                                            value={
                                              projectInstructions[project] || ""
                                            }
                                            onChange={(e) => {
                                              const note = e.target.value;
                                              setProjectInstructions(
                                                (current) => ({
                                                  ...current,
                                                  [project]: note,
                                                }),
                                              );
                                            }}
                                          />
                                        </label>
                                      </details>
                                    ),
                                  )}
                              </fieldset>
                            </ComposerPicker>
                          )}
                        </div>
                      )}
                      <ComposerPicker
                        className="model-picker"
                        title="Model options"
                        label="Model and effort"
                        description="model-identity"
                        hint={modelLabel}
                        summary={
                          <>
                            <Icon name="models" size={14} />
                            <span>Model</span>
                          </>
                        }
                      >
                        <div
                          className="model-panel"
                          role="group"
                          aria-label="Model and effort settings"
                        >
                          <div className="picker-identity">
                            <small>Selected model</small>
                            <strong>{modelLabel}</strong>
                          </div>
                          <label className="model-field">
                            Runtime
                            <select
                              aria-label="Routing mode"
                              value={route}
                              onChange={(e) => changeRuntime(e.target.value)}
                            >
                              {!routes.includes(route) && (
                                <option disabled value={route}>
                                  {runtimeName(route)} (unavailable)
                                </option>
                              )}
                              {routes.map((id) => (
                                <option key={id} value={id}>
                                  {runtimeName(id)}
                                </option>
                              ))}
                            </select>
                          </label>
                          {route.startsWith("provider:") ? (
                            <label className="model-field">
                              Model
                              <select
                                aria-label="Exact model ID"
                                required
                                value={model}
                                onChange={(e) => {
                                  setModel(e.target.value);
                                  setEffort("");
                                  setFast(false);
                                }}
                              >
                                <option value="">Choose model</option>
                                {provider?.models.map((m) => (
                                  <option key={m.id}>{m.id}</option>
                                ))}
                              </select>
                            </label>
                          ) : (
                            supportsModelOverride && (
                              <label className="model-field">
                                Model
                                <select
                                  aria-label="Model preset"
                                  value={customModel ? "__custom__" : model}
                                  onChange={(e) => {
                                    const custom =
                                      e.target.value === "__custom__";
                                    setCustomModel(custom);
                                    setModel(custom ? "" : e.target.value);
                                    setEffort("");
                                    setFast(false);
                                  }}
                                >
                                  <option value="">
                                    {configuredModel
                                      ? configuredModel + " (default)"
                                      : "Choose model"}
                                  </option>
                                  {runtime?.models
                                    ?.filter((id) => id !== configuredModel)
                                    .map((id) => (
                                      <option key={id}>{id}</option>
                                    ))}
                                  <option value="__custom__">
                                    Enter model ID…
                                  </option>
                                </select>
                              </label>
                            )
                          )}
                          {customModel && (
                            <label className="model-field">
                              Exact model ID
                              <input
                                value={model}
                                onChange={(e) => {
                                  setModel(e.target.value);
                                  setEffort("");
                                  setFast(false);
                                }}
                                maxLength={200}
                              />
                            </label>
                          )}
                          {(availableEfforts.length > 0 || canFast) &&
                            effortControl()}
                          {runtime?.auto_compact_tokens && (
                            <small>
                              Auto-compact up to{" "}
                              {runtime.auto_compact_tokens / 1000}k tokens
                            </small>
                          )}
                          {workflow === "team" && (
                            <small>
                              Planner and Reviewer use their selections in
                              Settings.
                            </small>
                          )}
                        </div>
                      </ComposerPicker>
                      <span className="sr-only" id="model-identity">
                        {modelLabel}
                      </span>
                      {(availableEfforts.length > 0 || canFast) && (
                        <ComposerPicker
                          className="model-picker effort-picker"
                          title="Reasoning options"
                          label="Quick effort"
                          description="current-effort"
                          hint={effortName(effortLabel) + " effort"}
                          summary={
                            <>
                              <Icon name="pulse" size={14} />
                              <span>Effort</span>
                              <span id="current-effort" className="sr-only">
                                {effortName(effortLabel)}
                                {fast && canFast ? " · Fast mode on" : ""}
                              </span>
                            </>
                          }
                        >
                          <div
                            className="model-panel"
                            role="group"
                            aria-label="Quick effort settings"
                          >
                            {effortControl()}
                          </div>
                        </ComposerPicker>
                      )}
                    </>
                  )}
                  <Button
                    type={replyHere ? "button" : "submit"}
                    className="composer-send"
                    disabled={!replyHere && !canSend}
                    aria-label={
                      replyHere
                        ? "Stop waiting"
                        : revisionTarget
                          ? "Submit revision"
                          : intent === "ask"
                            ? "Send message"
                            : "Queue task"
                    }
                    title={
                      replyHere
                        ? "Stop waiting for this reply"
                        : revisionTarget
                          ? "Send updated instructions to this task"
                          : intent === "ask"
                            ? "Send question"
                            : "Queue task"
                    }
                    aria-keyshortcuts={
                      replyHere ? undefined : "Control+Enter Meta+Enter"
                    }
                    onClick={
                      replyHere
                        ? (e) => {
                            e.preventDefault();
                            stopWaiting();
                          }
                        : undefined
                    }
                  >
                    {replyHere ? (
                      <span className="stop-glyph" aria-hidden="true" />
                    ) : (
                      <svg
                        aria-hidden="true"
                        width="20"
                        height="20"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M12 19V5m-6 6 6-6 6 6" />
                      </svg>
                    )}
                  </Button>
                </div>
              </form>
            </div>
          )}
          {token && <QuickNav page={page} navigate={navigate} />}
        </div>
      </div>
      {searchOpen && token && (
        <CommandMenu
          conversations={conversations}
          tasks={tasks}
          onPage={navigate}
          onChat={choose}
          onTask={openTask}
          close={() => setSearchOpen(false)}
        />
      )}
      {!token && (
        <Modal title="Connect to Syntropic" error={notice}>
          <form
            className="connect-form"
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
            <p className="subtle">
              Paste the token printed when you start Syntropic, or choose its
              local <code>state/token</code> file.
            </p>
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
            <Button type="submit" variant="primary" disabled={!entry.trim()}>
              Connect workspace
            </Button>
          </form>
        </Modal>
      )}
      {task && (
        <TaskInspector
          key={task.id + ":" + task.revision}
          task={task}
          related={relatedTasks}
          token={token}
          error={notice}
          action={action}
          reloadReview={async () => {
            const id = task.id;
            evidenceFocus.current = id;
            const ok = Boolean(await refresh());
            if (!ok && evidenceFocus.current === id)
              evidenceFocus.current = null;
            return ok;
          }}
          takeEvidenceFocus={() => {
            const requested = evidenceFocus.current === task.id;
            if (requested) evidenceFocus.current = null;
            return requested;
          }}
          open={openTask}
          onConversation={() => enterTaskThread(task)}
          close={() => {
            setError("");
            setSelected(null);
          }}
        />
      )}
      {notifications && (
        <Notifications
          snapshot={s}
          unread={unread}
          error={notice}
          close={() => {
            setError("");
            setNotifications(false);
          }}
          open={openTask}
          mark={() => action("/api/notifications/seen", {})}
        />
      )}
    </>
  );
}
function WorkspaceRoot() {
  const [session, setSession] = useState({ version: 0, reason: "" });
  return (
    <App
      key={session.version}
      authNotice={session.reason}
      disconnect={(reason = "") => {
        sessionStorage.removeItem("pawToken");
        localStorage.removeItem("pawConversation");
        setSession((old) => ({ version: old.version + 1, reason }));
      }}
    />
  );
}
createRoot(document.getElementById("root")!).render(<WorkspaceRoot />);
