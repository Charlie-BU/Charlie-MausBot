import { describe, expect, it } from "vitest";

import {
  FOLLOWING,
  topRow,
  transitionTranscriptFollow,
  wantsJumpToLatest,
  type TranscriptFollow,
  type TranscriptFollowEvent,
} from "./transcript-follow";

const run = (from: TranscriptFollow, ...events: TranscriptFollowEvent["type"][]) =>
  events.reduce((state, type) => transitionTranscriptFollow(state, { type } as TranscriptFollowEvent), from);

describe("following a transcript's end", () => {
  it("lets go when the reader navigates, and comes back only after leaving the end and returning", () => {
    const released = run(FOLLOWING, "navigated");
    expect(released).toEqual({ mode: "released", atEnd: true });
    expect(run(released, "reachedEnd"), "a scroll key at the end cannot re-arm").toBe(released);
    expect(run(released, "leftEnd")).toEqual({ mode: "released", atEnd: false });
    expect(run(released, "leftEnd", "reachedEnd")).toBe(FOLLOWING);
  });

  it("ignores the end band flickering while it follows a growing reply", () => {
    expect(run(FOLLOWING, "leftEnd", "reachedEnd", "leftEnd")).toBe(FOLLOWING);
  });

  it("follows again whenever the person asks for the end: a sent message or the latest button", () => {
    expect(run(FOLLOWING, "navigated", "leftEnd", "followEnd")).toBe(FOLLOWING);
  });

  it("offers the way down only once the reader is released away from the end", () => {
    expect(wantsJumpToLatest(FOLLOWING)).toBe(false);
    expect(wantsJumpToLatest(run(FOLLOWING, "navigated"))).toBe(false);
    expect(wantsJumpToLatest(run(FOLLOWING, "navigated", "leftEnd"))).toBe(true);
  });
});

describe("finding the top visible row", () => {
  it("locates the first saved row in O(log n) and tracks nearby scroll steps in O(1) measurements", () => {
    let scrollTop = 0;
    let reads = 0;
    const rowHeight = 50;
    const ids = [...Array.from({ length: 200 }, (_, i) => `m${i}`), "live:stream"];
    const scroller = { getBoundingClientRect: () => ({ top: 100, bottom: 500, height: 400 }) } as HTMLElement;
    const transcript = {
      querySelectorAll: () => ids.map((id, index) => ({
        dataset: { mid: id },
        getBoundingClientRect: () => {
          reads++;
          const top = 100 + index * rowHeight - scrollTop;
          return { top, bottom: top + rowHeight, height: rowHeight };
        },
      })),
    } as unknown as HTMLElement;

    scrollTop = 120 * rowHeight + 17;
    reads = 0;
    expect(topRow(scroller, transcript)).toEqual({ rowId: "m120", offsetWithinRow: 17 });
    expect(reads).toBeLessThanOrEqual(10);

    // Adjacent forward, same-row, and backward steps stay on the fast path.
    scrollTop = 121 * rowHeight + 4;
    reads = 0;
    expect(topRow(scroller, transcript)).toEqual({ rowId: "m121", offsetWithinRow: 4 });
    expect(reads).toBeLessThanOrEqual(3);

    scrollTop = 120 * rowHeight + 29;
    reads = 0;
    expect(topRow(scroller, transcript)).toEqual({ rowId: "m120", offsetWithinRow: 29 });
    expect(reads).toBeLessThanOrEqual(3);

    // Scrolling past the last saved row ignores trailing live rows.
    scrollTop = 200 * rowHeight + 10;
    expect(topRow(scroller, transcript)).toBeNull();
  });

  it("handles unrendered rows, nested [data-mid] wrappers, and prepends without losing the anchor", () => {
    const scroller = { getBoundingClientRect: () => ({ top: 100, bottom: 500, height: 400 }) } as HTMLElement;
    const makeRow = (id: string, rect: { top: number; bottom: number; height: number; width?: number }, nested = false) => ({
      dataset: { mid: id },
      parentElement: nested ? { closest: () => ({}) } : { closest: () => null },
      getBoundingClientRect: () => rect,
    });

    // An unrendered zero-rect row at the midpoint below the viewport must not skip visible rows before it.
    let nodes = [
      makeRow("m0", { top: 0, bottom: 50, height: 50, width: 600 }),
      makeRow("m1", { top: 50, bottom: 130, height: 80, width: 600 }),
      makeRow("m2", { top: 0, bottom: 0, height: 0, width: 0 }),
      makeRow("m3", { top: 130, bottom: 200, height: 70, width: 600 }),
      makeRow("m4", { top: 0, bottom: 0, height: 0, width: 0 }),
    ];
    const transcript = { querySelectorAll: () => nodes } as unknown as HTMLElement;
    expect(topRow(scroller, transcript)).toEqual({ rowId: "m1", offsetWithinRow: 50 });

    // Nested [data-mid] narration notes inside a larger outer wrapper are skipped so order stays monotonic.
    nodes = [
      makeRow("outer", { top: 60, bottom: 240, height: 180, width: 600 }),
      makeRow("nested-note", { top: 60, bottom: 90, height: 30, width: 600 }, true),
      makeRow("after", { top: 240, bottom: 320, height: 80, width: 600 }),
    ];
    expect(topRow(scroller, transcript)).toEqual({ rowId: "outer", offsetWithinRow: 40 });

    // Prepending older rows shifts indices; cached index must not pin to a stale row.
    nodes = [
      makeRow("old0", { top: -200, bottom: -100, height: 100, width: 600 }),
      makeRow("old1", { top: -100, bottom: 0, height: 100, width: 600 }),
      makeRow("old2", { top: 0, bottom: 80, height: 80, width: 600 }),
      makeRow("outer", { top: 80, bottom: 260, height: 180, width: 600 }),
    ];
    expect(topRow(scroller, transcript)).toEqual({ rowId: "outer", offsetWithinRow: 20 });
  });
});
