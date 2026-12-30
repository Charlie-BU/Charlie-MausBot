import { BuiButton, useBuiScope } from "@/beautiful";
import { CachedChatImage } from "./CachedChatImage";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ChevronRight, ClipboardPaste, FileText, LoaderCircle, MessageSquareText, RotateCw, X } from "lucide-react";
import { reducedMotion } from "@/lib/onboarding";
import { cn } from "@/lib/cn";
import {
  attachmentImageUrl,
  byteLength,
  countLines,
  intakeFiles,
  imageBytesLeft,
  imageSlotsLeft,
  type Attachment,
  type PasteAttachment,
} from "@/lib/composer-attachments";
import { AttachmentPreviewDialog, previewImage, type PreviewImage } from "./AttachmentPreview";
import { CitationBadge } from "./CitationUI";
import type { CitationAttachment } from "@/lib/citations";
import { t } from "@/lib/i18n";
import { attachNoticeText, pasteSummaryText } from "@/lib/attach-notice";

/** Electron 32 removed File.path — only the preload can name a file. */
export function pathForFile(file: File): string {
  return window.ogb?.getPathForFile?.(file) ?? "";
}

export function ComposerAttachments({
  items,
  onAdd,
  onRemove,
  onRetry,
  onChangeCitation,
  onDisplayInChatBox,
  allowImages = true,
  notice,
  onNotice,
  onPendingChange,
  uploadImage,
}: {
  items: Attachment[];
  onAdd: (attachments: Attachment[]) => void;
  onRemove: (id: string) => void;
  onRetry?: (id: string) => void;
  onChangeCitation: (citation: CitationAttachment) => void;
  onDisplayInChatBox: (attachment: PasteAttachment) => void;
  allowImages?: boolean;
  notice: string | null;
  onNotice: (notice: string | null) => void;
  onPendingChange?: (pending: boolean) => void;
  uploadImage: (file: File) => Promise<Attachment | null>;
}) {
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<PreviewImage | null>(null);
  const previous = useRef({ live: items, displayed: items });
  const [leaving, setLeaving] = useState<Attachment[]>([]);
  const liveIds = new Set(items.map(item => item.id));
  const citationIds = items.filter(item => item.kind === "citation").map(item => item.id);
  const animate = !reducedMotion();
  const pending = animate ? leaving.filter(item => !liveIds.has(item.id)) : [];
  const removed = animate ? previous.current.live.filter(item =>
    item.kind !== "citation" && !liveIds.has(item.id)) : [];
  const exitingIds = new Set([...pending, ...removed].map(item => item.id));
  const before = new Map<string | undefined, Attachment[]>();
  let anchor: string | undefined;
  for (const item of [...previous.current.displayed].reverse()) {
    if (liveIds.has(item.id)) anchor = item.id;
    else if (exitingIds.has(item.id)) before.set(anchor, [item, ...(before.get(anchor) ?? [])]);
  }
  const displayed = items.flatMap(item => [...(before.get(item.id) ?? []), item]).concat(before.get(undefined) ?? []);

  useLayoutEffect(() => {
    previous.current = { live: items, displayed };
    if (removed.length || pending.length !== leaving.length) setLeaving([...pending, ...removed]);
  });
  useEffect(() => {
    if (leaving.length === 0) return;
    const timer = window.setTimeout(() => setLeaving([]), 200);
    return () => window.clearTimeout(timer);
  }, [leaving]);

  // dragenter/dragleave fire once per element crossed, so the overlay tracks depth.
  const depth = useRef(0);
  // A drop past the images the message can still take is left out with a notice.
  const imageSlots = imageSlotsLeft(items);
  const imageBytes = imageBytesLeft(items);
  const callbacks = useRef({ onAdd, onNotice, onPendingChange, allowImages, imageSlots, imageBytes, uploadImage });
  callbacks.current = { onAdd, onNotice, onPendingChange, allowImages, imageSlots, imageBytes, uploadImage };
  const pendingDrops = useRef(new Set<symbol>());

  useEffect(() => {
    const carriesFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");

    const onEnter = (e: DragEvent) => {
      if (!carriesFiles(e)) return;
      depth.current += 1;
      setDragging(true);
    };
    const onLeave = (e: DragEvent) => {
      if (!carriesFiles(e)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setDragging(false);
    };
    // Without preventDefault the window navigates to the dropped file.
    const onOver = (e: DragEvent) => {
      if (carriesFiles(e)) e.preventDefault();
    };
    const onDrop = async (e: DragEvent) => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      depth.current = 0;
      setDragging(false);
      const files = Array.from(e.dataTransfer?.files ?? []);
      const operation = Symbol("attachment-drop");
      pendingDrops.current.add(operation);
      callbacks.current.onPendingChange?.(true);
      try {
        const { attachments, problems } = await intakeFiles(files, {
          allowImages: callbacks.current.allowImages,
          getPath: pathForFile,
          uploadImage: callbacks.current.uploadImage,
          imageSlots: callbacks.current.imageSlots,
          imageBytes: callbacks.current.imageBytes,
        });
        if (attachments.length) callbacks.current.onAdd(attachments);
        const message = attachNoticeText(problems);
        if (message) callbacks.current.onNotice(message);
      } finally {
        if (pendingDrops.current.delete(operation)) callbacks.current.onPendingChange?.(false);
      }
    };

    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("dragover", onOver);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("drop", onDrop);
    };
  }, []);

  return (
    <>
      {dragging && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-bui-scrim p-10">
          <div className="rounded-2xl border-2 border-dashed border-bui-brand/70 bg-bui-surface px-8 py-6 text-[14px] font-medium text-bui-ink shadow-bui-overlay">
            {t("composer.dropToAttach")}
          </div>
        </div>
      )}

      {notice && (
        <div className="mb-2 flex items-start gap-2 py-1 font-mono text-[12px] text-bui-warning">
          <span className="min-w-0 flex-1">{notice}</span>
          <BuiButton
            variant="ghost"
            size="xs"
            onClick={() => onNotice(null)}
            aria-label={t("composer.notice.dismiss")}
            className="size-5 shrink-0 rounded p-0"
          >
            <X size={12} />
          </BuiButton>
        </div>
      )}

      {displayed.length > 0 && (
        <div className="mb-2 flex min-w-0 flex-wrap items-end gap-2">
          {displayed.map((a) =>
            a.kind === "citation" ? (
              <CitationBadge
                key={a.id}
                ordinal={citationIds.indexOf(a.id) + 1}
                citation={a}
                onChange={onChangeCitation}
                onRemove={() => onRemove(a.id)}
                solid
              />
            ) : a.kind === "image" ? (
              <div key={a.id} inert={!liveIds.has(a.id)} aria-hidden={!liveIds.has(a.id) || undefined}
                className={cn("group relative aspect-square w-16 max-w-full rounded-lg md:w-20", attachmentFade(liveIds.has(a.id)))}>
                <BuiButton
                  variant="ghost"
                  onClick={() => {
                    if (a.failed && onRetry) {
                      onRetry(a.id);
                      return;
                    }
                    const image = previewImage(a.path, a.name);
                    const src = image?.src ?? a.previewUrl;
                    if (src) setPreview(image ?? { src, name: a.name });
                  }}
                  disabled={!a.failed && !attachmentImageUrl(a.path) && !a.previewUrl}
                  aria-busy={a.uploading || undefined}
                  title={a.failed ? `${a.failed}` : undefined}
                  className="relative block size-full overflow-hidden rounded-[inherit] p-0 disabled:cursor-default"
                  aria-label={a.failed ? `${a.name}: ${a.failed}` : t("attach.previewAria", { name: a.name })}
                >
                  <CachedChatImage
                    src={attachmentImageUrl(a.path) ?? a.previewUrl}
                    alt={a.name}
                    loading="eager"
                    fetchPriority="high"
                    className={cn("size-full object-cover", a.failed && "opacity-60")}
                  />
                  {a.uploading && (
                    <span className="absolute bottom-1.5 end-1.5 flex size-6 items-center justify-center rounded-full bg-[rgb(0_0_0/0.65)] text-[rgb(255_255_255)] shadow-sm">
                      <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
                    </span>
                  )}
                  {a.failed && (
                    <span className="absolute bottom-1.5 end-1.5 flex size-6 items-center justify-center rounded-full bg-bui-warning text-[rgb(255_255_255)] shadow-sm">
                      <RotateCw size={13} aria-hidden="true" />
                    </span>
                  )}
                </BuiButton>
                <BuiButton
                  variant="ghost"
                  onClick={() => onRemove(a.id)}
                  aria-label={t("composer.chip.removeFile")}
                  className="absolute end-1 top-1 flex size-6 min-h-0 min-w-0 items-center justify-center rounded-full bg-[rgb(0_0_0/0.65)] p-0 text-[rgb(255_255_255)] opacity-0 hover:bg-[rgb(0_0_0/0.8)] hover:text-[rgb(255_255_255)] group-focus-within:opacity-100 group-hover:opacity-100 touch:opacity-100"
                >
                  <X size={15} aria-hidden="true" />
                </BuiButton>
              </div>
            ) : (
              <div key={a.id} inert={!liveIds.has(a.id)} aria-hidden={!liveIds.has(a.id) || undefined}
                className={cn("flex min-h-[42px] max-w-full items-center gap-2 self-end rounded-xl bg-bui-surface px-2.5 text-[12px] text-bui-muted shadow-bui-hairline", attachmentFade(liveIds.has(a.id)))}>
                {a.kind === "paste" ? (
                  <>
                    <ClipboardPaste size={14} className="shrink-0" aria-hidden="true" />
                    <span className="min-w-0 truncate text-bui-ink">{t("composer.chip.pasted")} · {pasteSummaryText(a)}</span>
                    <BuiButton variant="ghost" onClick={() => onDisplayInChatBox(a)}
                      aria-label={t("composer.chip.displayLabel")} title={t("composer.chip.display")}
                      className={attachmentActionClass}>
                      <MessageSquareText size={14} aria-hidden="true" />
                    </BuiButton>
                  </>
                ) : (
                  <>
                    <FileText size={14} className="shrink-0" aria-hidden="true" />
                    <span dir="auto" title={a.name} className="min-w-0 truncate text-bui-ink">{a.name}</span>
                  </>
                )}
                <BuiButton
                  variant="ghost"
                  onClick={() => onRemove(a.id)}
                  aria-label={t(a.kind === "paste" ? "composer.chip.removePasted" : "composer.chip.removeFile")}
                  title={t(a.kind === "paste" ? "composer.chip.removePasted" : "composer.chip.removeFile")}
                  className={attachmentActionClass}
                >
                  <X size={13} aria-hidden="true" />
                </BuiButton>
              </div>
            ),
          )}
        </div>
      )}
      {preview && <AttachmentPreviewDialog image={preview} onClose={() => setPreview(null)} />}
    </>
  );
}

function attachmentFade(visible: boolean) {
  return cn("transition-opacity duration-200 motion-reduce:transition-none [html[data-reduced-motion=true]_&]:transition-none",
    visible ? "opacity-100 starting:opacity-0" : "opacity-0 pointer-events-none");
}


const attachmentActionClass = "size-7 shrink-0 rounded-lg p-0 text-bui-muted hover:bg-bui-hover hover:text-bui-ink";

export function SentPastedText({ pastes }: { pastes: readonly string[] }) {
  return pastes.map((text, index) => <SentPasteChip key={index} text={text} />);
}

function SentPasteChip({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const cardScope = useBuiScope("mb-1 ms-auto w-fit min-w-0 max-w-full overflow-hidden rounded-xl bg-bui-surface text-[12px] text-bui-ink shadow-bui-hairline");
  return (
    <div {...cardScope}>
      <BuiButton variant="ghost" aria-controls={bodyId} aria-expanded={open} onClick={() => setOpen(!open)}
        className="flex h-auto min-h-10 w-full items-center justify-start gap-2 rounded-none px-2.5 py-2 text-start font-normal whitespace-normal hover:bg-bui-hover">
        <ClipboardPaste size={14} className="shrink-0 text-bui-muted" aria-hidden="true" />
        <span className="min-w-0 flex-1">{t("composer.chip.pasted")} · {pasteSummaryText({ lines: countLines(text), size: byteLength(text) })}</span>
        <ChevronRight size={14} aria-hidden="true" className={cn("shrink-0 text-bui-muted motion-safe:transition-transform motion-safe:duration-200", open && "rotate-90")} />
      </BuiButton>
      <div id={bodyId} inert={!open} aria-hidden={!open || undefined}
        className={cn("grid [contain:inline-size] motion-safe:transition-[grid-template-rows,opacity] motion-safe:duration-200 motion-safe:ease-in-out",
          open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0")}>
        <div className="min-h-0 min-w-0 overflow-clip">
          <pre dir="auto" className="max-h-64 overflow-auto whitespace-pre-wrap break-all px-2.5 pb-2">{text}</pre>
        </div>
      </div>
    </div>
  );
}
