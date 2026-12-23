import { useEffect, useRef, useState } from "react";

export type BrowserNotificationStatus = NotificationPermission | "unavailable";
export function reportedPermission(
  native: BrowserNotificationStatus,
  site?: PermissionState,
): BrowserNotificationStatus {
  if (native === "unavailable") return native;
  if (site === "granted" || site === "denied") return site;
  return native;
}
function nativeState(): BrowserNotificationStatus {
  return typeof window !== "undefined" && "Notification" in window
    ? Notification.permission
    : "unavailable";
}

/** Reads site-local permission without showing a prompt. Only a user action can call request(). */
export function useBrowserNotifications(active: boolean) {
  const [status, setStatus] = useState(nativeState);
  const current = useRef(status);
  function update(next: BrowserNotificationStatus) {
    current.current = next;
    setStatus(next);
  }
  useEffect(() => {
    if (!active) return;
    let live = true,
      serial = 0,
      report: PermissionStatus | undefined;
    const changed = () => {
      if (live) update(reportedPermission(nativeState(), report?.state));
    };
    async function sync() {
      const n = ++serial;
      let latest: PermissionStatus | undefined;
      if (nativeState() !== "unavailable" && navigator.permissions?.query) {
        try {
          latest = await navigator.permissions.query({ name: "notifications" });
        } catch {
          /* Some browsers only expose Notification.permission. */
        }
      }
      if (!live || n !== serial) return;
      report?.removeEventListener?.("change", changed);
      report = latest;
      report?.addEventListener?.("change", changed);
      changed();
    }
    void sync();
    window.addEventListener("focus", sync);
    return () => {
      live = false;
      serial++;
      report?.removeEventListener?.("change", changed);
      window.removeEventListener("focus", sync);
    };
  }, [active]);
  async function request() {
    if (current.current !== "default") return current.current;
    const answer = await Notification.requestPermission();
    update(answer);
    return answer;
  }
  return { status, current, request };
}
