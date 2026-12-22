import { BuiButton, BuiTextArea, renderPortal, useBuiScope, usePortalHost, usePresence } from "@/beautiful";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { cn } from "@/lib/cn";
import { ArrowUpRight, Check, MessageSquare, Pencil, Quote, Trash2, X } from "lucide-react";
import {
  CITATION_MAX_COMMENT_LENGTH,
  CITATION_MAX_QUOTE_LENGTH,
  citationAttachment,
  createCitationTextSelector,
  withCitationComment,
  type CitationAttachment,
  type CitationSource,
} from "@/lib/citations";
import { captureCitationSelection, findCitationSource, resolveCitationRange, citationShortcutHint, citationTabShortcut, isCitationShortcut } from "@/lib/citations-dom";
import { isMacPlatform } from "@/lib/keyboard-shortcuts";
import { sendsMessage, useSendKey } from "@/lib/send-key";
import { intlLocale, t } from "@/lib/i18n";

type Point = { left: number; top: number };

function place(element: HTMLElement, point: Point): void {
  const rect = element.getBoundingClientRect();
  const width = element.offsetWidth || rect.width;
  const height = element.offsetHeight || rect.height;
  element.style.left = `${Math.max(8, Math.min(point.left, window.innerWidth - width - 8))}px`;
  element.style.top = `${Math.max(8, Math.min(point.top, window.innerHeight - height - 8))}px`;
}

function placeByAnchor(element: HTMLElement, rect: DOMRect): void {
  const coarse = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)")?.matches === true;
  if (coarse) {
    const below = rect.bottom + 14;
    const fitsBelow = below + element.offsetHeight <= window.innerHeight - 8;
    const above = rect.top - element.offsetHeight - 14;
    place(element, { left: rect.left, top: fitsBelow || above < 8 ? below : above });
    return;
  }
  const above = rect.top - element.offsetHeight - 8;
  place(element, { left: rect.left, top: above >= 8 ? above : rect.bottom + 8 });
}

function firstCharacterRect(selection: Range): DOMRect {
  const first = selection.cloneRange();
  const start = first.startContainer;
  if (start instanceof Text && first.startOffset < start.length) {
    const codePoint = start.data.codePointAt(first.startOffset)!;
    first.setEnd(start, first.startOffset + (codePoint > 0xffff ? 2 : 1));
  }
  return first.getClientRects().item(0) ?? first.getBoundingClientRect();
}

function focusComposer(): void {
  requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-tour="composer"] [role=textbox]')?.focus());
}

function CitationEditor({
  citation,
  point,
  selectionRange: selected,
  onSave,
  onCancel,
}: {
  citation: CitationAttachment;
  point?: Point;
  selectionRange?: Range;
  onSave: (citation: CitationAttachment) => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [comment, setComment] = useState(citation.comment ?? "");
  const [selectionRange] = useState(() => {
    if (selected || point) return selected;
    const source = findCitationSource(document, citation);
    return source ? resolveCitationRange(source, citation) : null;
  });
  useLayoutEffect(() => {
    if (selected || !selectionRange) return;
    const scroller = selectionRange.startContainer.parentElement?.closest<HTMLElement>("[data-bot-list-scroll]");
    if (!scroller) return;
    const bounds = scroller.getBoundingClientRect();
    const anchor = firstCharacterRect(selectionRange);
    if (anchor.top < bounds.top + (ref.current?.offsetHeight ?? 0) + 8 || anchor.bottom > bounds.bottom) {
      scroller.scrollTop += anchor.top - (bounds.top + bounds.height / 2);
    }
  }, [selected, selectionRange]);
  const sendKey = useSendKey();
  const tooLong = comment.length > CITATION_MAX_COMMENT_LENGTH;
  useLayoutEffect(() => {
    const update = () => {
      const editor = ref.current;
      if (!editor) return;
      if (selectionRange) { placeByAnchor(editor, firstCharacterRect(selectionRange)); return; }
      const input = point ? null : document.querySelector<HTMLElement>('[data-tour="composer"] [role=textbox]');
      const rect = input?.getBoundingClientRect();
      place(editor, point ?? {
        left: rect ? rect.left + (rect.width - editor.offsetWidth) / 2 : 8,
        top: rect ? rect.top - editor.offsetHeight - 8 : 8,
      });
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [point, selectionRange, tooLong]);
  useLayoutEffect(() => {
    if (!selectionRange || !globalThis.CSS?.highlights || typeof Highlight === "undefined") return;
    CSS.highlights.set("citation-selection", new Highlight(selectionRange));
    return () => { CSS.highlights.delete("citation-selection"); };
  }, [selectionRange]);
  useEffect(() => { inputRef.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !ref.current?.contains(event.target)) onCancel();
    };
    document.addEventListener("pointerdown", dismiss, true);
    return () => document.removeEventListener("pointerdown", dismiss, true);
  }, [onCancel]);
  const host = usePortalHost();
  const scope = useBuiScope("fixed z-50 w-[min(19rem,calc(100vw-1rem))] text-bui-ink");
  return renderPortal(
    <div
      ref={ref}
      role="dialog"
      aria-label={t("chat.citation.commentDialog")}
      {...scope}
      style={point}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape" && !event.nativeEvent.isComposing) {
          event.preventDefault();
          onCancel();
        }
      }}
    >
      <div className="flex min-h-9 items-center gap-2 rounded-full bg-bui-elevated p-1 ps-3.5 shadow-bui-overlay">
        <BuiTextArea
          unstyled
          ref={inputRef}
          dir="auto"
          value={comment}
          rows={1}
          aria-label={t("chat.citation.commentLabel")}
          aria-invalid={tooLong || undefined}
          placeholder={t("chat.citation.commentPlaceholder")}
          onChange={(value) => setComment(value)}
          onKeyDown={(event) => {
            if (sendsMessage(event.nativeEvent, sendKey)) {
              event.preventDefault();
              if (!tooLong) onSave(withCitationComment(citation, comment));
            }
          }}
          className="min-w-0 flex-1 resize-none border-0 bg-transparent p-0 text-[12.5px] leading-5 text-bui-ink outline-none placeholder:text-bui-faint"
        />
        <BuiButton variant="primary" title={t("common.save")} aria-label={t("common.save")} disabled={tooLong}
          onClick={() => onSave(withCitationComment(citation, comment))}
          className="size-7 shrink-0 rounded-full p-0">
          <Check size={15} aria-hidden="true" />
        </BuiButton>
      </div>
      {tooLong && <p role="status" className="mx-4 mt-1 rounded-lg bg-bui-surface px-2.5 py-1 text-xs text-bui-danger shadow-bui-card">{t("chat.citation.commentTooLong", { count: CITATION_MAX_COMMENT_LENGTH.toLocaleString(intlLocale()) })}</p>}
    </div>,
    host,
  );
}

export function CitationSelectionToolbar({
  viewportRef,
  onAdd,
}: {
  viewportRef: RefObject<HTMLElement | null>;
  onAdd: (citation: CitationAttachment) => void;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const tabShortcut = useRef(citationTabShortcut()).current;
  const isMac = useRef(isMacPlatform()).current;
  const [captured, setCaptured] = useState<{
    citation: CitationAttachment;
    selectionRange: Range;
  } | null>(null);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!captured) tabShortcut.reset();
    const update = () => {
      if (editing) return;
      const viewport = viewportRef.current;
      const selection = viewport ? captureCitationSelection(viewport, window.getSelection()) : null;
      if (!selection) { setCaptured(null); return; }
      const { citationSource: messageId, citationOwnerType: ownerType, citationOwner: ownerId, citationThread: threadId } = selection.source.dataset;
      if (!messageId || !ownerId || !threadId || (ownerType !== "bot" && ownerType !== "group")) { setCaptured(null); return; }
      setCaptured({
        citation: selection.selector.text.length <= CITATION_MAX_QUOTE_LENGTH
          ? citationAttachment({ ownerType, ownerId, threadId, messageId }, selection.selector)
          : {
              kind: "citation",
              version: 1,
              id: "selection-too-long",
              quote: selection.selector.text,
              source: { ownerType, ownerId, threadId, messageId, ...selection.selector },
              size: selection.selector.text.length,
            },
        selectionRange: selection.range,
      });
    };
    document.addEventListener("selectionchange", update);
    viewportRef.current?.addEventListener("pointerup", update);
    viewportRef.current?.addEventListener("keyup", update);
    const focusAction = (event: KeyboardEvent) => {
      if (!captured) return;
      if (editing) {
        // Holding the shortcut keeps repeating it after the card opens; keep those repeats from reaching the browser.
        if (event.repeat && isCitationShortcut(event, isMac)) event.preventDefault();
        return;
      }
      if (isCitationShortcut(event, isMac)) {
        if (captured.citation.quote.length > CITATION_MAX_QUOTE_LENGTH) return;
        event.preventDefault();
        event.stopPropagation();
        setEditing(true);
        return;
      }
      tabShortcut.handle(event, buttonRef.current);
    };
    document.addEventListener("keydown", focusAction, true);
    return () => {
      document.removeEventListener("selectionchange", update);
      viewportRef.current?.removeEventListener("pointerup", update);
      viewportRef.current?.removeEventListener("keyup", update);
      document.removeEventListener("keydown", focusAction, true);
    };
  }, [captured, editing, isMac, tabShortcut, viewportRef]);

  useLayoutEffect(() => {
    if (!captured || editing) return;
    const update = () => {
      const button = buttonRef.current;
      if (!button) return;
      placeByAnchor(button, firstCharacterRect(captured.selectionRange));
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [captured, editing]);
  if (!captured) return null;
  if (editing) {
    return <CitationEditor
      citation={captured.citation}
      selectionRange={captured.selectionRange}
      onCancel={() => { setEditing(false); setCaptured(null); focusComposer(); }}
      onSave={(citation) => {
        onAdd(citation);
        window.getSelection()?.removeAllRanges();
        setEditing(false);
        setCaptured(null);
        focusComposer();
      }}
    />;
  }
  return <CiteButton
    buttonRef={buttonRef}
    tooLong={captured.citation.quote.length > CITATION_MAX_QUOTE_LENGTH}
    shortcut={{ hint: citationShortcutHint(isMac), keys: isMac ? "Meta+L" : "Control+L" }}
    onCite={() => setEditing(true)}
    onDismiss={() => setCaptured(null)}
  />;
}

function CiteButton({ buttonRef, point, tooLong, shortcut, onCite, onDismiss }: {
  buttonRef: RefObject<HTMLButtonElement | null>;
  point?: Point;
  tooLong: boolean;
  shortcut?: { hint: string; keys: string };
  onCite: () => void;
  onDismiss: () => void;
}) {
  const hint = !tooLong && shortcut;
  const host = usePortalHost();
  const scope = useBuiScope("fixed z-50 flex h-9 items-center gap-1.5 rounded-full bg-bui-elevated px-3.5 text-[12.5px] font-medium text-bui-ink shadow-bui-overlay hover:bg-bui-hover disabled:text-bui-danger");
  return renderPortal(
    <BuiButton
      ref={buttonRef}
      disabled={tooLong}
      aria-label={t(tooLong ? "chat.citation.tooLongLabel" : "chat.citation.citeLabel")}
      aria-keyshortcuts={hint ? hint.keys : undefined}
      title={tooLong ? undefined : hint ? `${t("chat.citation.citeLabel")} (${hint.hint})` : t("chat.citation.citeLabel")}
      onPointerDown={(event) => event.preventDefault()}
      onClick={onCite}
      onKeyDown={(event) => {
        if (event.key === "Escape") { event.preventDefault(); onDismiss(); }
      }}
      data-theme={scope["data-theme"]}
      className={scope.className}
      style={point}
    >
      <Quote size={13} aria-hidden="true" /> {t(tooLong ? "chat.citation.shorten" : "chat.citation.cite")}
      {hint && <kbd aria-hidden="true" className="bui-kbd">{hint.hint}</kbd>}
    </BuiButton>,
    host,
  );
}

/** Cite for text the person selected inside a page in chat. The page reports the selection, so its keys stay
 * the page's own: no shortcut here. Once the card is open it stays, as chat's does, whatever the page selects. */
export function PageCitationButton({ selection, source, onAdd, onDismiss }: {
  selection: { text: string; point: Point } | null;
  source: Omit<CitationSource, "start" | "end" | "prefix" | "suffix">;
  onAdd: (citation: CitationAttachment) => void;
  onDismiss: () => void;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useState<{ citation: CitationAttachment; point: Point } | null>(null);
  const point = editing ? null : selection?.point;
  useLayoutEffect(() => {
    if (!point) return;
    const update = () => { if (buttonRef.current) place(buttonRef.current, point); };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [point]);
  if (editing) {
    const done = () => { setEditing(null); onDismiss(); focusComposer(); };
    return <CitationEditor citation={editing.citation} point={editing.point} onCancel={done} onSave={(saved) => { onAdd(saved); done(); }} />;
  }
  if (!selection) return null;
  const cite = () => {
    const selector = createCitationTextSelector(selection.text, 0, selection.text.length);
    if (selector) setEditing({ citation: citationAttachment(source, selector), point: selection.point });
  };
  return <CiteButton buttonRef={buttonRef} point={selection.point} tooLong={selection.text.length > CITATION_MAX_QUOTE_LENGTH} onCite={cite} onDismiss={onDismiss} />;
}

const detailAction = "size-6 rounded-md p-0 text-bui-muted hover:bg-bui-hover hover:text-bui-ink";

export function CitationBadge({
  citation,
  onChange,
  onRemove,
  onNavigate,
  ordinal,
  solid = false,
}: {
  citation: CitationAttachment;
  ordinal: number;
  onChange?: (citation: CitationAttachment) => void;
  onRemove?: () => void;
  onNavigate?: () => Promise<boolean>;
  /** Render the opaque composer card variant instead of the compact sent chip. */
  solid?: boolean;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const detailsRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const restoreTriggerFocus = () => requestAnimationFrame(() => triggerRef.current?.focus());
  useEffect(() => {
    if (!open) return;
    detailsRef.current?.focus({ preventScroll: true });
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !detailsRef.current?.contains(event.target) && !triggerRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", dismiss, true);
    return () => document.removeEventListener("pointerdown", dismiss, true);
  }, [open]);
  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const trigger = triggerRef.current;
      const details = detailsRef.current;
      if (!trigger || !details) return;
      const rect = trigger.getBoundingClientRect();
      placeByAnchor(details, rect);
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [open]);
  const host = usePortalHost();
  const presence = usePresence(open, 140);
  const detailsScope = useBuiScope("bui-popover-card fixed z-50 grid max-h-[min(24rem,calc(100dvh-1rem))] w-[min(22rem,calc(100vw-1rem))] grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-1.5 overflow-auto rounded-bui-card bg-bui-elevated px-3 py-2.5 text-start text-[13px] leading-[1.4] text-bui-ink shadow-bui-overlay");
  const quoteLine = citation.quote.replace(/\s+/g, " ");
  const commentLine = citation.comment?.replace(/\s+/g, " ").trim() || "";
  if (editing && onChange) {
    return <CitationEditor
      citation={citation}
      onCancel={() => { setEditing(false); restoreTriggerFocus(); }}
      onSave={(next) => { onChange(next); setEditing(false); restoreTriggerFocus(); }}
    />;
  }
  const detailsDialog = presence.mounted && renderPortal(
    <div
      role="dialog"
      aria-label={t("chat.citation.details")}
      tabIndex={-1}
      data-state={presence.state}
      {...detailsScope}
      {...presence.exitProps}
      ref={detailsRef}
      aria-modal="true"
      onKeyDown={(event) => {
        if (event.key === "Escape") { event.preventDefault(); setOpen(false); restoreTriggerFocus(); return; }
        if (event.key !== "Tab") return;
        const focusables = [...event.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled), [href], [tabindex]:not([tabindex='-1'])")];
        if (!focusables.length) { event.preventDefault(); return; }
        const first = focusables[0]!, last = focusables[focusables.length - 1]!;
        if (event.shiftKey && (document.activeElement === first || document.activeElement === event.currentTarget)) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }}
    >
      <span className="tabular-nums text-bui-muted">{ordinal}.</span>
      <dl className="min-w-0">
        <dt className="text-bui-muted">{t("chat.citation.selectedText")}</dt>
        <dd dir="auto" className="mt-0.5 whitespace-pre-wrap [overflow-wrap:anywhere]">{citation.quote}</dd>
        {citation.comment && <>
          <dt className="mt-2 text-bui-muted">{t("chat.citation.comment")}</dt>
          <dd dir="auto" className="mt-0.5 whitespace-pre-wrap [overflow-wrap:anywhere]">{citation.comment}</dd>
        </>}
      </dl>
      <div className="flex gap-0.5 text-bui-muted">
        {onChange && <BuiButton variant="ghost" className={detailAction} title={t("chat.citation.editComment")} aria-label={t("chat.citation.editComment")} onClick={() => { setOpen(false); setEditing(true); }}><Pencil size={14} /></BuiButton>}
        {onRemove && <BuiButton variant="ghost" className={detailAction} title={t("chat.citation.remove")} aria-label={t("chat.citation.remove")} onClick={() => { onRemove(); focusComposer(); }}><Trash2 size={14} /></BuiButton>}
        {onNavigate && <BuiButton variant="ghost" className={detailAction} title={t("chat.citation.goToSource")} aria-label={t("chat.citation.goToSource")} onClick={() => { void onNavigate().then(found => { setUnavailable(!found); if (found) setOpen(false); }); }}><ArrowUpRight size={17} /></BuiButton>}
      </div>
      {unavailable && <p role="status" className="col-span-2 col-start-2 mt-2 text-xs text-bui-warning">{t("chat.citation.unavailable")}</p>}
    </div>,
    host,
  );
  if (solid || onRemove) {
    return (
      <span
        data-citation-chip="composer"
        className="group/cite relative inline-flex min-h-[42px] max-w-[290px] min-w-0 items-center gap-2 self-end rounded-bui-card bg-bui-surface py-1.5 ps-2.5 pe-1.5 text-bui-ink shadow-bui-card transition-[box-shadow,background-color] duration-150 hover:shadow-bui-raised"
      >
        <BuiButton
          variant="ghost"
          ref={triggerRef}
          onClick={() => { setUnavailable(false); setOpen((value) => !value); }}
          aria-expanded={open}
          aria-label={t("chat.citation.open", { quote: citation.quote.slice(0, 80) })}
          className="flex h-auto min-w-0 flex-1 items-center justify-start gap-2 rounded-md bg-transparent p-0 text-start font-normal text-bui-ink shadow-none hover:bg-transparent"
        >
          <span aria-hidden="true" className="h-[22px] w-[2.5px] shrink-0 rounded-full bg-bui-faint transition-colors group-hover/cite:bg-bui-muted" />
          <span className="min-w-0 flex-1">
            <span dir="auto" className="block truncate text-[13px] leading-[1.35] text-bui-ink">{quoteLine}</span>
            {commentLine && (
              <span dir="auto" className="mt-0.5 flex items-center gap-1 truncate text-[11px] leading-tight text-bui-muted">
                <MessageSquare size={10} className="shrink-0" aria-hidden="true" />
                <span className="truncate">{commentLine}</span>
              </span>
            )}
          </span>
        </BuiButton>
        {onRemove && (
          <BuiButton
            variant="ghost"
            onClick={onRemove}
            aria-label={t("chat.citation.remove")}
            title={t("chat.citation.remove")}
            className="flex size-7 min-h-0 min-w-0 shrink-0 items-center justify-center rounded-full p-0 text-bui-faint hover:bg-bui-hover hover:text-bui-ink"
          >
            <X size={13} aria-hidden="true" />
          </BuiButton>
        )}
        {detailsDialog}
      </span>
    );
  }
  return (
    <span className="relative inline-flex max-w-full items-center">
      <BuiButton
        variant="ghost"
        ref={triggerRef}
        data-citation-chip="sent"
        onClick={() => { setUnavailable(false); setOpen((value) => !value); }}
        aria-expanded={open}
        aria-label={t("chat.citation.open", { quote: citation.quote.slice(0, 80) })}
        className="group/cite inline-flex h-auto min-h-[32px] max-w-[280px] items-center justify-start gap-2 rounded-bui-control bg-bui-surface py-1 ps-2 pe-2.5 text-start text-[12px] font-normal leading-snug text-bui-muted shadow-bui-hairline transition-[box-shadow,color] duration-150 hover:bg-bui-surface hover:text-bui-ink hover:shadow-bui-card"
      >
        <span aria-hidden="true" className="my-0.5 w-[2.5px] shrink-0 self-stretch rounded-full bg-bui-line-strong transition-colors group-hover/cite:bg-bui-muted" />
        <span dir="auto" className="min-w-0 flex-1 truncate">{quoteLine}</span>
        {commentLine && <span aria-hidden="true" title={t("chat.citation.comment")} className="size-1.5 shrink-0 rounded-full bg-bui-faint" />}
        <ArrowUpRight size={12} aria-hidden="true" className="shrink-0 text-bui-faint opacity-60 transition-opacity group-hover/cite:opacity-100 group-focus-within/cite:opacity-100 touch:opacity-100 rtl:-scale-x-100" />
      </BuiButton>
      {detailsDialog}
    </span>
  );
}

export function SentCitations({ citations, onNavigate, className = "mt-2" }: { className?: string; citations: CitationAttachment[]; onNavigate: (citation: CitationAttachment) => Promise<boolean> }) {
  if (!citations.length) return null;
  return <div className={cn("flex flex-wrap gap-1.5", className)}>{citations.map((citation, index) => <CitationBadge ordinal={index + 1} key={citation.id} citation={citation} onNavigate={() => onNavigate(citation)} />)}</div>;
}
