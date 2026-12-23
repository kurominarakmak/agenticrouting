import { describe, expect, it } from "vitest";
import { observeInbox } from "../src/notifications";

describe("browser alert watermark", () => {
  it("does not replay an existing inbox; the first item after an empty inbox is new", () => {
    const deliveries: number[] = [];
    const sink = (n: { id: number }) => {
      deliveries.push(n.id);
    };
    expect(observeInbox(null, [{ id: 2 }], true, sink)).toBe(2);
    expect(deliveries).toEqual([]);
    const zero = observeInbox(null, [], true, sink);
    expect(zero).toBe(0);
    expect(observeInbox(zero, [{ id: 1 }], true, sink)).toBe(1);
    expect(deliveries).toEqual([1]);
  });
  it("an unavailable browser sink cannot stall a snapshot or repeat an attempted alert", () => {
    const ids: number[] = [];
    const throwing = (n: { id: number }) => {
      ids.push(n.id);
      throw new Error("not available");
    };
    const next = observeInbox(
      0,
      [{ id: 3 }, { id: 2 }, { id: 1 }],
      true,
      throwing,
    );
    expect(next).toBe(3);
    expect(ids.sort()).toEqual([1, 2, 3]);
    expect(observeInbox(next, [{ id: 3 }, { id: 2 }], true, throwing)).toBe(3);
    expect(observeInbox(3, [{ id: 4 }], false, throwing)).toBe(4);
    expect(ids.length).toBe(3);
  });
});
