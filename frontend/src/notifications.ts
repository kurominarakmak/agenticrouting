/** Advance for every successful snapshot, even when this device can't display a native alert. */
export function observeInbox<T extends { id: number }>(
  previous: number | null,
  items: readonly T[],
  enabled: boolean,
  show: (item: T) => void,
): number {
  const newest = items.reduce(
    (max, item) => Math.max(max, item.id),
    previous ?? 0,
  );
  if (previous !== null && enabled) {
    const chronological = items
      .filter((item) => item.id > previous)
      .sort((a, b) => a.id - b.id);
    for (const item of chronological) {
      try {
        show(item);
      } catch {
        /* OS support is best-effort; the in-app inbox is authoritative. */
      }
    }
  }
  return newest;
}
