/**
 * Whether the transcript keeps its live end in view. `atEnd` only matters once released: while following, the
 * transcript is at its end by definition.
 */
export type TranscriptFollow =
  | { readonly mode: "following" }
  | { readonly mode: "released"; readonly atEnd: boolean };

export type TranscriptFollowEvent =
  /** The person moved the transcript away from where it follows: a scroll up, a scroll key, a scrollbar grab. */
  | { readonly type: "navigated" }
  /** The person asked for the end: they sent a message, pressed "latest", or pulled down at the end. */
  | { readonly type: "followEnd" }
  | { readonly type: "reachedEnd" }
  | { readonly type: "leftEnd" };

export const FOLLOWING: TranscriptFollow = { mode: "following" };

export function transitionTranscriptFollow(state: TranscriptFollow, event: TranscriptFollowEvent): TranscriptFollow {
  switch (event.type) {
    case "navigated":
      return state.mode === "released" ? state : { mode: "released", atEnd: true };
    case "followEnd":
      return FOLLOWING;
    case "reachedEnd":
      // A scroll key pressed at the end stays released until the transcript has left the end and come back.
      return state.mode === "released" && !state.atEnd ? FOLLOWING : state;
    case "leftEnd":
      // While following, every streamed chunk leaves the end band for a frame before the follow scroll catches up.
      return state.mode === "released" && state.atEnd ? { mode: "released", atEnd: false } : state;
  }
}

/** The "latest" button shows once the reader has left the end; it waits a moment so a switch or a settle never flashes it. */
export const JUMP_TO_LATEST_DELAY_MS = 150;

export function wantsJumpToLatest(state: TranscriptFollow): boolean {
  return state.mode === "released" && !state.atEnd;
}

/** A row's box: `display: contents` rows have an all-zero own box, so fall back to their contents' range. */
function rowBox(row: Element): { top: number; bottom: number; height: number; width?: number } {
  const own = row.getBoundingClientRect();
  if (own.height > 0 || (own.width ?? 0) > 0 || own.top !== 0 || own.bottom !== 0
    || typeof document === "undefined" || typeof document.createRange !== "function") return own;
  const range = document.createRange();
  range.selectNodeContents(row);
  return range.getBoundingClientRect();
}

function isUnrenderedBox(box: { top: number; bottom: number; height?: number; width?: number }): boolean {
  return (box.height ?? 0) === 0 && (box.width ?? 0) === 0 && box.top === 0 && box.bottom === 0;
}

const ROW_SELECTOR = "[data-mid]";
const lastTopIndex = new WeakMap<HTMLElement, number>();

/** The first saved row at the top of the view, and how far above the view's top its own top lies. */
export function topRow(scroller: HTMLElement, transcript: HTMLElement): { rowId: string; offsetWithinRow: number } | null {
  if (typeof transcript.querySelectorAll !== "function") return null;
  const nodes = transcript.querySelectorAll<HTMLElement>(ROW_SELECTOR);
  const rows: { el: HTMLElement; id: string }[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i]!;
    const id = el.dataset.mid;
    if (!id || id.startsWith("live:")) continue;
    // Skip nested rows inside another message wrapper so vertical order stays monotonic.
    if (el.parentElement?.closest?.(ROW_SELECTOR)) continue;
    rows.push({ el, id });
  }
  if (!rows.length) return null;
  const top = scroller.getBoundingClientRect().top;
  const measured = (index: number) => {
    const box = rowBox(rows[index]!.el);
    return isUnrenderedBox(box) ? null : box;
  };
  const remember = (index: number, box: { top: number; bottom: number }) => {
    lastTopIndex.set(transcript, index);
    return { rowId: rows[index]!.id, offsetWithinRow: top - box.top };
  };

  const cached = lastTopIndex.get(transcript);
  if (cached !== undefined && cached < rows.length) {
    const cur = measured(cached);
    if (cur) {
      if (cur.bottom > top) {
        if (cached === 0) return remember(0, cur);
        const prev = measured(cached - 1);
        if (prev && prev.bottom <= top) return remember(cached, cur);
        if (prev) {
          if (cached === 1) return remember(0, prev);
          const beforePrev = measured(cached - 2);
          if (beforePrev && beforePrev.bottom <= top) return remember(cached - 1, prev);
        }
      } else if (cached + 1 < rows.length) {
        const next = measured(cached + 1);
        if (next && next.bottom > top) return remember(cached + 1, next);
      }
    }
  }

  let lo = 0;
  let hi = rows.length;
  let bestIndex = -1;
  let bestBox: { top: number; bottom: number } | undefined;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    let probe = mid;
    let box = measured(probe);
    while (!box && probe + 1 < hi) {
      probe++;
      box = measured(probe);
    }
    if (box) {
      if (box.bottom > top) {
        bestIndex = probe;
        bestBox = box;
        hi = mid;
      } else {
        lo = probe + 1;
      }
      continue;
    }
    probe = mid - 1;
    while (probe >= lo && !box) {
      box = measured(probe);
      if (!box) probe--;
    }
    if (!box) break;
    if (box.bottom > top) {
      bestIndex = probe;
      bestBox = box;
      hi = probe;
    } else {
      break;
    }
  }
  return bestIndex >= 0 && bestBox ? remember(bestIndex, bestBox) : null;
}

/** The scrollTop that puts `rowId` back where `topRow` found it, or undefined when the row is not drawn. */
export function rowScrollTop(scroller: HTMLElement, transcript: HTMLElement, rowId: string, offsetWithinRow: number): number | undefined {
  if (typeof transcript.querySelectorAll !== "function") return undefined;
  const row = Array.from(transcript.querySelectorAll<HTMLElement>(ROW_SELECTOR)).find((candidate) => candidate.dataset.mid === rowId);
  if (!row) return undefined;
  const target = scroller.scrollTop + rowBox(row).top - scroller.getBoundingClientRect().top + offsetWithinRow;
  return Math.max(0, Math.min(target, scroller.scrollHeight - scroller.clientHeight));
}
