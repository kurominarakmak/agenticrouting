import { useEffect, useRef, useState } from "react";
import { type Snapshot } from "../api";
import { AppearanceControl, type Appearance } from "../components/Appearance";
import { PageHeading, Panel } from "../components/System";
import { Button } from "../vendor/Button";
import { Json } from "../renderers";
import { AgentSettings } from "../AgentSettings";
import type { useBrowserNotifications } from "../browserNotifications";
import type { ConfigurationEditor } from "../configurationDraft";

export type ConfigurationSection =
  "providers" | "roles" | "limits" | "delivery";
const configSections: Record<ConfigurationSection, string> = {
  providers: "Provider connections",
  roles: "Agent assignments",
  limits: "Execution limits",
  delivery: "Repository delivery",
};
type Props = {
  editor: ConfigurationEditor;
  reload: () => void;
  browserAlerts: ReturnType<typeof useBrowserNotifications>;
  entry: ConfigurationSection | null;
  snapshot: Snapshot | null;
  theme: { mode: Appearance; change: (m: Appearance) => void };
  discover: () => Promise<void>;
  disconnect: () => void;
  runtimeName: (id: string) => string;
  action: (
    path: string,
    data: unknown,
    onConflict?: () => void,
  ) => Promise<unknown>;
};
const routingModes = [
  "auto",
  "local-only",
  "codex-chatgpt",
  "claude-subscription",
  "glm-coding-plan",
  "dsh-local",
];
export function SettingsView({
  editor: configuration,
  reload,
  browserAlerts,
  entry,
  snapshot: s,
  theme,
  discover,
  disconnect,
  runtimeName,
  action,
}: Props) {
  const browser = browserAlerts.status;
  const [saving, setSaving] = useState(false),
    [alertStatus, setAlertStatus] = useState("");
  const editor = useRef<HTMLDetailsElement>(null);
  function openEditor(section: ConfigurationSection) {
    const root = editor.current;
    if (!root) return;
    root.open = true;
    requestAnimationFrame(() => {
      const heading = root.querySelector<HTMLElement>(
        '[data-settings-section="' + section + '"]',
      );
      if (heading) {
        heading.focus({ preventScroll: true });
        heading.scrollIntoView({ block: "start", behavior: "instant" });
      }
    });
  }
  const ready = !!s;
  useEffect(() => {
    if (entry && ready) openEditor(entry);
  }, [entry, ready]);
  const lock = useRef(false);
  const enabled = !!s?.settings.notifications;
  async function toggle(deviceOnly = false) {
    if (
      !s ||
      lock.current ||
      (!enabled && (browser === "unavailable" || browser === "denied"))
    )
      return;
    lock.current = true;
    setSaving(true);
    setAlertStatus("");
    try {
      if (enabled && !deviceOnly) {
        if (await action("/api/settings", { notifications: false }))
          setAlertStatus("Workspace browser alerts disabled.");
        return;
      }
      const answer = await browserAlerts.request();
      if (answer !== "granted") {
        setAlertStatus(
          answer === "denied"
            ? "Notifications are blocked by this browser. Change site permissions to enable alerts."
            : "No browser permission was granted; workspace preferences were not changed.",
        );
        return;
      }
      if (
        s.settings.notifications ||
        (await action("/api/settings", { notifications: true }))
      )
        setAlertStatus("Workspace browser alerts enabled.");
    } catch {
      setAlertStatus(
        "Browser alerts are unavailable here. Your workspace preference was not changed.",
      );
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }
  return (
    <>
      <PageHeading
        label="Preferences"
        title="Settings"
        description="Make this workspace yours. Provider access and delivery permissions stay explicit."
      />
      <Panel
        icon="sun"
        title="Display"
        description="Choose how Syntropic looks on this device."
      >
        <AppearanceControl mode={theme.mode} change={theme.change} />
      </Panel>
      <Panel
        icon="settings"
        title="Workspace preferences"
        description="Changes here save immediately."
      >
        {!s ? (
          <p role="status">Loading workspace preferences…</p>
        ) : (
          <>
            <label className="setting-line">
              <strong>Default Ask routing</strong>
              <select
                disabled={!s}
                value={s?.settings.routing || "auto"}
                onChange={(e) =>
                  void action("/api/settings", { routing: e.target.value })
                }
              >
                {routingModes.map((m) => (
                  <option value={m} key={m}>
                    {runtimeName(m)}
                  </option>
                ))}
              </select>
            </label>
            <label className="setting-line">
              <span>Review verified changes before completion</span>
              <input
                type="checkbox"
                disabled={!s}
                checked={!!s?.settings.review_before_done}
                onChange={(e) =>
                  void action("/api/settings", {
                    review_before_done: e.target.checked,
                  })
                }
              />
            </label>
            <div className="setting-line">
              <div>
                <strong>Browser alerts</strong>
                <small>
                  Workspace-wide preference; each browser must also allow
                  notifications.
                </small>
              </div>
              <Button
                variant="outline"
                disabled={
                  !s ||
                  saving ||
                  (!enabled &&
                    (browser === "unavailable" || browser === "denied"))
                }
                onClick={() => void toggle()}
              >
                {enabled ? "Disable browser alerts" : "Enable browser alerts"}
              </Button>
            </div>
            {s && enabled && browser === "default" && (
              <Button
                variant="outline"
                disabled={saving}
                onClick={() => void toggle(true)}
              >
                Allow on this browser
              </Button>
            )}
            {browser === "denied" && (
              <p className="subtle">
                This browser blocks notifications. Change notification
                permission in this site’s browser settings to allow them.
              </p>
            )}
            {s && (
              <small>
                Workspace alerts {s.settings.notifications ? "on" : "off"} ·
                this browser: {browser}
              </small>
            )}
            {alertStatus && (
              <p role="status" className="subtle">
                {alertStatus}
              </p>
            )}
          </>
        )}
      </Panel>
      <Panel
        icon="settings"
        title="Configuration"
        description="Go straight to the settings for your providers, agents, and repositories."
      >
        <nav className="config-nav" aria-label="Configuration sections">
          {(
            Object.entries(configSections) as [ConfigurationSection, string][]
          ).map(([key, label]) => (
            <Button
              variant="outline"
              disabled={!s}
              key={key}
              onClick={() => openEditor(key)}
            >
              {label}
            </Button>
          ))}
        </nav>
      </Panel>
      <details ref={editor} className="card settings-advanced">
        <summary>Providers, agents, and delivery</summary>
        {s && configuration.draft ? (
          <AgentSettings
            editor={configuration}
            draft={configuration.draft}
            inventory={s.registry.providers || []}
            runtimes={s.registry.runtimes || []}
            repositories={s.resources.repositories || []}
            save={(orchestration, revision, onConflict) =>
              action(
                "/api/settings",
                { orchestration, expected_orchestration_revision: revision },
                () => {
                  onConflict();
                  reload();
                },
              )
            }
            refreshModels={discover}
          />
        ) : (
          <p role="status">Loading configuration…</p>
        )}
      </details>
      <details className="card">
        <summary>Remote setup and configuration</summary>
        <p>
          Private remote setup: <code>python3 ops.py remote</code>. Requires
          Tailscale Serve and token authentication.
        </p>
        <Json value={s?.settings} label="Current settings" />
      </details>
      <Button variant="outline" onClick={disconnect}>
        Sign out
      </Button>
    </>
  );
}
