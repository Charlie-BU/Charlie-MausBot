import { BuiButton, isFrontModal, renderPortal, useBuiScope, useModalFocus, usePortalHost } from "@/beautiful";
// Security: local files and videos load only after an explicit action, through the server's exact-message file
// authorization.
import { useEffect, useMemo, useRef, useState } from "react";
import { fromMarkdown } from "mdast-util-from-markdown";
import { ChevronDown, ChevronUp, Download, Film, LoaderCircle, Music, Play, X } from "lucide-react";
import { attachmentBasename, PREVIEW_MAX_BYTES, type TranscriptFileAttachment, type TranscriptImageAttachment } from "@/lib/composer-attachments";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { windowsPathDestinations } from "../../shared/markdown-windows-paths";
import { decodedLinkPath, localFilePath } from "./ChatMarkdown";
import {
  AttachedFileChip,
  AttachmentPreviewDialog,
  AttachmentThumbnail,
  CHAT_IMAGE_THUMBNAIL,
  useLocalFileSave,
  saveFailureText,
  previewImage,
  messageImagePreviewUrl,
  requestMessageFile,
  safeDownloadFilename,
  type MessageAttachmentContext,
  type PreviewImage,
} from "./AttachmentPreview";
import { imeComposing } from "@/lib/send-key";
import { SaveIconButton } from "./HtmlFilePreview";
import { useRevealOriginalMenu } from "./RevealOriginalMenu";

export interface GalleryFile extends TranscriptFileAttachment {
  linked?: boolean;
  imageRef?: { asset: "attachment" | "link"; index: number };
}

export function isImageOnlyMarkdown(text: string): boolean {
  if (!text.includes("![")) return false;
  const { children } = fromMarkdown(text, { mdastExtensions: [windowsPathDestinations] });
  const blocks = children.filter(block => block.type !== "definition");
  return blocks.length > 0 && blocks.every(block => block.type === "paragraph" && block.children.every(
    node => node.type === "image" || node.type === "imageReference" || node.type === "break"
      || (node.type === "text" && !node.value.trim())
      || ((node.type === "link" || node.type === "linkReference") && node.children.length === 1
        && (node.children[0]?.type === "image" || node.children[0]?.type === "imageReference")),
  ));
}

type MarkdownNode = {
  type: string;
  url?: string;
  identifier?: string;
  children?: MarkdownNode[];
  position?: { start: { offset?: number } };
};

export function fileIdentity(path: string): string {
  // Presentation deduplication only, never an authorization check.
  if (/^file:\/\//i.test(path)) return localFilePath(path) ?? path;
  return decodedLinkPath(path);
}

const imageFile = (path: string) => /\.(?:avif|bmp|gif|heic|heif|ico|jpe?g|png|svg|tiff?|webp)$/i.test(fileIdentity(path));

export function collectMessageFiles(text: string, existingPaths: readonly string[] = []): GalleryFile[] {
  const tree: MarkdownNode = fromMarkdown(text, { mdastExtensions: [windowsPathDestinations] });
  const definitions = new Map<string, string>();
  const links: MarkdownNode[] = [];
  const pending = [tree];
  while (pending.length) {
    const node = pending.pop()!;
    if (node.type === "definition" && node.identifier && node.url && !definitions.has(node.identifier)) {
      definitions.set(node.identifier, node.url);
    } else if (node.type === "link" || node.type === "linkReference") {
      if (!node.children?.some((child) => child.type === "image" || child.type === "imageReference")) links.push(node);
    }
    if (node.children) pending.push(...[...node.children].reverse());
  }
  const seen = new Set(existingPaths.map(fileIdentity));
  return links.flatMap((node) => {
    const href = node.url ?? (node.identifier ? definitions.get(node.identifier) : undefined);
    const path = localFilePath(href);
    if (!path || !href) return [];
    const identity = fileIdentity(href);
    if (seen.has(identity)) return [];
    seen.add(identity);
    // Security: send the authored spelling; the server owns the one decode at its authorization boundary.
    const index = node.position?.start.offset;
    const imageRef = index !== undefined && imageFile(identity) ? { asset: "link" as const, index } : undefined;
    return [{ path: href, name: safeDownloadFilename(attachmentBasename(identity)), linked: true, ...(imageRef && { imageRef }) }];
  });
}

export function isVideoAttachment(path: string): boolean {
  return /\.(?:mp4|m4v|webm|mov)$/i.test(fileIdentity(path));
}

export function isAudioAttachment(path: string): boolean {
  return /\.(?:mp3|m4a|aac|wav|ogg|oga|opus|flac)$/i.test(fileIdentity(path));
}

type MessageAttachmentEntry = { path: string; kind?: string; name?: string; source?: string };
/** A bot's attach-file copy path -> the original it was copied from, for the desktop app's Show in Finder / folder. */
export type AttachmentOriginals = Readonly<Record<string, string>>;
const originalOf = (originals: AttachmentOriginals | undefined, path: string) => originals && Object.hasOwn(originals, path) ? originals[path] : undefined;
const NO_GENERATED_ATTACHMENTS: readonly MessageAttachmentEntry[] = [];

export function splitMessageAttachments(attachments: readonly MessageAttachmentEntry[] = NO_GENERATED_ATTACHMENTS): { images: string[]; files: GalleryFile[]; originals: AttachmentOriginals } {
  const images: string[] = [];
  const files: GalleryFile[] = [];
  const originals: Record<string, string> = {};
  for (const [index, attachment] of attachments.entries()) {
    if (attachment.source && (attachment.kind === "file" || attachment.kind === "image")) originals[attachment.path] = attachment.source;
    if (attachment.kind === "file" || (attachment.kind === "image" && !previewImage(attachment.path))) {
      const name = attachment.name || attachmentBasename(attachment.path);
      const imageRef = attachment.kind === "image" || imageFile(attachment.path) || imageFile(name) ? { asset: "attachment" as const, index } : undefined;
      files.push({ path: attachment.path, name, private: true, ...(imageRef && { imageRef }) });
    }
    else if (attachment.kind === "image" || attachment.kind === undefined) images.push(attachment.path);
  }
  return { images, files, originals };
}

export function replyAttachmentGroup(text: string, attachments: readonly MessageAttachmentEntry[] = NO_GENERATED_ATTACHMENTS): {
  images: string[];
  files: GalleryFile[];
  delivered: Record<string, string>;
  originals: AttachmentOriginals;
} {
  const attached = splitMessageAttachments(attachments);
  const links = collectMessageFiles(text);
  const linkedNames = new Set(links.map((link) => link.name));
  const delivered: Record<string, string> = {};
  const files: GalleryFile[] = [];
  const deliveredNames = new Map<string, number>();
  for (const file of attached.files) deliveredNames.set(file.name, (deliveredNames.get(file.name) ?? 0) + 1);
  for (const file of attached.files) {
    if (!file.imageRef && linkedNames.has(file.name) && deliveredNames.get(file.name) === 1) delivered[file.name] = file.path;
    else files.push(file);
  }
  const taken = new Set([...attached.images, ...attached.files.map((file) => file.path), ...Object.values(attached.originals)].map(fileIdentity));
  for (const link of links) {
    if (Object.hasOwn(delivered, link.name) || taken.has(fileIdentity(link.path))) continue;
    if (link.imageRef || isVideoAttachment(link.path) || isAudioAttachment(link.path)) files.push(link);
  }
  return { images: attached.images, files, delivered, originals: attached.originals };
}

export function MessageAttachmentGallery({ text, attachments = NO_GENERATED_ATTACHMENTS, message, eager, className }: {
  text: string;
  attachments?: readonly MessageAttachmentEntry[];
  message: MessageAttachmentContext;
  eager?: boolean;
  className?: string;
}) {
  const attached = useMemo(() => splitMessageAttachments(attachments), [attachments]);
  const files = useMemo(
    () => [...attached.files, ...collectMessageFiles(text, [...attached.images, ...attached.files.map((file) => file.path), ...Object.values(attached.originals)])],
    [text, attached],
  );
  return <AttachmentGallery images={attached.images} files={files} originals={attached.originals} message={message} eager={eager} photoStrip="oriented" className={className} />;
}

const MEDIA_STALL_MS = 15_000;
const MEDIA_STALL_RETRIES = 2;

/**
 * A proxy or tailnet hiccup can leave a response open with no bytes moving, which would spin "Loading" forever.
 * Abort an attempt after a quiet stretch and start a fresh request; the caller's signal still cancels everything.
 */
async function withStallRetry<T>(
  signal: AbortSignal,
  unavailable: string,
  load: (signal: AbortSignal, progress: () => void) => Promise<T>,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    const controller = new AbortController();
    let stalled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const progress = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { stalled = true; controller.abort(); }, MEDIA_STALL_MS);
    };
    const forward = () => controller.abort();
    signal.addEventListener("abort", forward, { once: true });
    progress();
    try {
      return await load(controller.signal, progress);
    } catch (reason) {
      if (!stalled || signal.aborted) throw reason;
      if (attempt >= MEDIA_STALL_RETRIES) throw new Error(unavailable);
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", forward);
    }
  }
}

const VIDEO_MIMES = ["video/mp4", "video/webm", "video/quicktime", "video/x-m4v"];

/** Security: the server's MIME is required as well as the filename, so arbitrary bytes never become UI. */
export function loadMessageVideo(
  file: GalleryFile,
  message: MessageAttachmentContext,
  signal: AbortSignal,
): Promise<Blob | string> {
  return withStallRetry(signal, t("attach.videoUnavailable"), (attempt, progress) => readMessageVideo(file, message, attempt, progress));
}

async function readMessageVideo(
  file: GalleryFile,
  message: MessageAttachmentContext,
  signal: AbortSignal,
  progress: () => void,
): Promise<Blob | string> {
  const response = await requestMessageFile(file.path, message, signal, { mediaLink: true });
  progress();
  if (response.headers.get("x-openmausbot-media") === "1") return messageMediaLink(await response.json().catch(() => null), message, VIDEO_MIMES, t("attach.videoUnavailable"));
  const mime = response.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
  if (!mime || !VIDEO_MIMES.includes(mime)) {
    await response.body?.cancel();
    throw new Error(t("attach.videoUnavailable"));
  }
  const declared = Number(response.headers.get("content-length"));
  if (declared > PREVIEW_MAX_BYTES) {
    await response.body?.cancel();
    throw previewTooLarge(declared);
  }
  // Keep this bounded even if a reverse proxy omits Content-Length.
  const reader = response.body?.getReader();
  if (!reader) throw new Error(t("attach.videoUnavailable"));
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    for (;;) {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      // Bytes read so far are not the file size, so this says only the preview limit; still no Retry.
      if (size > PREVIEW_MAX_BYTES) throw Object.assign(new Error(t("attach.fileTooLarge")), { code: "file_too_large" });
      chunks.push(new Uint8Array(value));
      progress();
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  return new Blob(chunks, { type: mime });
}

/** Security: only this message's own file route, never a URL the response could point anywhere else. */
function messageMediaLink(body: unknown, message: MessageAttachmentContext, mimes: readonly string[], unavailable: string): string {
  const { url, mime } = (body ?? {}) as { url?: unknown; mime?: unknown };
  const route = `/api/threads/${encodeURIComponent(message.threadId)}/messages/${encodeURIComponent(message.messageId)}/file?media=`;
  if (typeof url !== "string" || !url.startsWith(route) || !/^[\w-]+$/.test(url.slice(route.length))
    || typeof mime !== "string" || !mimes.includes(mime)) {
    throw new Error(unavailable);
  }
  return url;
}

function megabytes(bytes: number): string {
  return `${Math.ceil(bytes / (1024 * 102.4)) / 10} MB`;
}

/** Only the inline player reads the whole file into memory; the download below still saves it. */
export function previewTooLarge(bytes: number): Error {
  const message = t("attach.previewTooLarge", { size: megabytes(bytes), limit: megabytes(PREVIEW_MAX_BYTES) });
  return Object.assign(new Error(message), { code: "file_too_large" });
}

function VideoAttachment({ file, message, layout }: {
  file: GalleryFile;
  message: MessageAttachmentContext;
  layout?: "square" | "oriented" | "beneath";
}) {
  const [open, setOpen] = useState(false);
  const save = useLocalFileSave(file.path, file.name, message);
  const size = layout === "beneath" ? "h-24 w-32" : layout === "oriented" ? "aspect-[4/3] w-48" : CHAT_IMAGE_THUMBNAIL;
  const tileScope = useBuiScope(cn("group/video relative min-w-0 max-w-full", size));
  return (
    <div {...tileScope}>
      <BuiButton variant="ghost" aria-haspopup="dialog" data-bui-hint={file.name}
        aria-label={t("attach.previewVideo", { name: file.name })} onClick={() => setOpen(true)}
        className={cn("absolute inset-0 flex p-0 size-full items-center justify-center overflow-hidden bg-gradient-to-br from-bui-canvas to-bui-inset text-bui-ink shadow-bui-card inset-ring inset-ring-bui-line focus-visible:outline-2 focus-visible:outline-bui-brand",
          layout === "beneath" ? "rounded-bui-window" : "rounded-bui-control")}>
        <span className="flex size-10 items-center justify-center rounded-full bg-bui-media/60 text-bui-paper motion-safe:transition-transform motion-safe:group-hover/video:scale-105">
          <Play size={18} className="ms-0.5" fill="currentColor" aria-hidden="true" />
        </span>
        <span className="absolute bottom-2 start-2 flex items-center gap-1 text-[11px] font-medium text-bui-muted" aria-hidden="true">
          <Film size={12} />{fileIdentity(file.path).split(".").pop()?.toUpperCase()}
        </span>
      </BuiButton>
      <div className="absolute end-1 top-1 rounded-full bg-bui-surface/90 opacity-0 touch:opacity-100 group-hover/video:opacity-100 group-focus-within/video:opacity-100">
        <SaveIconButton name={file.name} save={save} retryable={save.retryable} />
      </div>
      {save.state === "failed" && <p role="alert" data-bui-hint={saveFailureText(save)} className="pointer-events-none absolute inset-x-0 bottom-0 truncate rounded-b-lg bg-bui-surface p-1 text-xs text-bui-danger">{saveFailureText(save)}</p>}
      {open && <VideoPreviewDialog file={file} message={message} onClose={() => setOpen(false)} />}
    </div>
  );
}

function VideoPreviewDialog({ file, message, onClose }: {
  file: GalleryFile;
  message: MessageAttachmentContext;
  onClose: () => void;
}) {
  const host = usePortalHost();
  const dialog = useModalFocus<HTMLDivElement>(true, undefined, host);
  const scope = useBuiScope("fixed inset-0 z-[70] flex items-center justify-center overflow-hidden overscroll-none bg-bui-media text-bui-paper outline-none");
  const video = useRef<HTMLVideoElement>(null);
  const [preview, setPreview] = useState<string>();
  const [error, setError] = useState("");
  const [tooLarge, setTooLarge] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const { path, name } = file;
  const { threadId, messageId } = message;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || imeComposing(event)) return;
      if (!dialog.current || !isFrontModal(dialog.current)) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  useEffect(() => {
    const controller = new AbortController();
    let blobUrl: string | undefined;
    loadMessageVideo({ path, name }, { threadId, messageId }, controller.signal).then(source => {
      if (controller.signal.aborted) return;
      if (typeof source === "string") setPreview(source);
      else {
        blobUrl = URL.createObjectURL(source);
        setPreview(blobUrl);
      }
    }).catch((reason: unknown) => {
      if (controller.signal.aborted) return;
      setError(reason instanceof Error ? reason.message : t("attach.videoUnavailable"));
      setTooLarge((reason as { code?: unknown } | null)?.code === "file_too_large");
    });
    return () => {
      controller.abort();
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [path, name, threadId, messageId, attempt]);
  useEffect(() => {
    const player = video.current;
    if (player) player.focus();
    else dialog.current?.focus();
    return () => player?.pause();
  }, [preview, error, dialog]);

  const label = t("attach.previewVideo", { name });
  return renderPortal(
    <div ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-label={label} data-overlay-fade="in"
      {...scope}
      onClick={event => {
        event.stopPropagation();
        if (event.target === event.currentTarget) onClose();
      }}>
      {error ? (
        <div className="flex max-w-sm flex-col items-center gap-3 p-4 text-center text-sm">
          <p role="alert">{error}</p>
          {!preview && !tooLarge && <BuiButton size="sm" onClick={() => { setError(""); setAttempt(value => value + 1); }}>{t("chat.retry")}</BuiButton>}
          {!preview && <AttachedFileChip file={file} linked={file.linked} message={message} />}
        </div>
      ) : preview ? (
        <video ref={video} src={preview} controls autoPlay playsInline tabIndex={0} aria-label={label}
          className="h-[calc(100dvh-7rem)] w-full object-contain"
          onError={() => setError(t("attach.videoUnavailable"))} />
      ) : (
        <span role="status" className="flex items-center gap-2 text-sm"><LoaderCircle className="animate-spin" size={18} />{t("attach.videoLoading")}</span>
      )}
      <div className="absolute end-3 top-3 flex items-center gap-2">
        {preview && <a href={preview} download={name} aria-label={t("attach.downloadAria", { name })}
          className="flex h-10 items-center gap-2 rounded-full bg-bui-paper/10 px-3 text-sm text-bui-paper hover:bg-bui-paper/20">
          <Download size={16} />{t("attach.download")}
        </a>}
        <BuiButton variant="ghost" size="sm" aria-label={t("attach.closeVideo")} onClick={onClose}
          className="size-10 rounded-full bg-bui-paper/10 text-bui-paper hover:bg-bui-paper/20 hover:text-bui-paper" icon={<X size={20} />} />
      </div>
    </div>, host,
  );
}

const AUDIO_MIMES = ["audio/mpeg", "audio/mp4", "audio/x-m4a", "audio/aac", "audio/wav", "audio/x-wav", "audio/wave", "audio/ogg", "audio/opus", "audio/flac", "audio/x-flac"];

export function loadMessageAudio(
  file: GalleryFile,
  message: MessageAttachmentContext,
  signal: AbortSignal,
): Promise<Blob | string> {
  return withStallRetry(signal, t("attach.audioUnavailable"), (attempt, progress) => readMessageAudio(file, message, attempt, progress));
}

async function readMessageAudio(
  file: GalleryFile,
  message: MessageAttachmentContext,
  signal: AbortSignal,
  progress: () => void,
): Promise<Blob | string> {
  // A server that links only videos answers 415; it still sends the bytes to a plain request.
  const response = await requestMessageFile(file.path, message, signal, { mediaLink: true }).catch((reason: unknown) => {
    if ((reason as { status?: unknown } | null)?.status !== 415) throw reason;
    return requestMessageFile(file.path, message, signal);
  });
  progress();
  if (response.headers.get("x-openmausbot-media") === "1") return messageMediaLink(await response.json().catch(() => null), message, AUDIO_MIMES, t("attach.audioUnavailable"));
  const mime = response.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
  if (!mime || !AUDIO_MIMES.includes(mime)) {
    await response.body?.cancel();
    throw new Error(t("attach.audioUnavailable"));
  }
  const declared = Number(response.headers.get("content-length"));
  if (declared > PREVIEW_MAX_BYTES) {
    await response.body?.cancel();
    throw new Error(t("attach.fileTooLarge"));
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error(t("attach.audioUnavailable"));
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    for (;;) {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > PREVIEW_MAX_BYTES) throw new Error(t("attach.fileTooLarge"));
      chunks.push(new Uint8Array(value));
      progress();
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  return new Blob(chunks, { type: mime });
}

function AudioAttachment({ file, message }: { file: GalleryFile; message: MessageAttachmentContext }) {
  const [src, setSrc] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => () => { if (src?.startsWith("blob:")) URL.revokeObjectURL(src); }, [src]);

  const load = async () => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError("");
    try {
      const source = await loadMessageAudio(file, message, controller.signal);
      if (!controller.signal.aborted) setSrc(typeof source === "string" ? source : URL.createObjectURL(source));
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : t("attach.audioUnavailable"));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
      if (request.current === controller) request.current = null;
    }
  };

  return (
    <div className="inline-flex w-72 max-w-full flex-col gap-1.5 rounded-bui-window border border-bui-line bg-bui-inset/60 px-3 py-2.5 text-left">
      <div className="flex items-center gap-2">
        {src ? <Music size={14} className="shrink-0 text-bui-link" aria-hidden="true" />
          : (
            <BuiButton variant="ghost" size="sm" disabled={loading} onClick={() => void load()} aria-label={t("attach.previewAudio", { name: file.name })}
              className="size-7" icon={loading ? <LoaderCircle size={14} className="animate-spin" /> : <Play size={13} fill="currentColor" />} />
          )}
        <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-bui-ink" data-hint-truncated="" data-bui-hint={file.name}>{file.name}</span>
        {src && <a href={src} download={file.name} aria-label={t("attach.saveAria", { name: file.name })} data-bui-hint={t("attach.saveAria", { name: file.name })}
          className="shrink-0 rounded-bui-control p-1 text-bui-muted interaction:bg-bui-hover hover:text-bui-ink"><Download size={14} /></a>}
      </div>
      {src && !error && <audio src={src} controls autoPlay preload="metadata" aria-label={t("attach.previewAudio", { name: file.name })} onError={() => { setSrc(null); setError(t("attach.audioUnavailable")); }} className="h-9 w-full" />}
      {error && <p role="alert" className="text-[11px] text-bui-danger">{error}</p>}
    </div>
  );
}

type GalleryItem = { key: string; source?: string } & (
  | { kind: "image"; image: PreviewImage; fallback?: GalleryFile }
  | { kind: "video" | "audio" | "file"; file: GalleryFile }
);

const BENEATH_LIMIT = 6;

export function AttachmentGallery({ images = [], files = [], originals, message, eager = false, beneath = false, photoStrip, alignEnd = false, className }: {
  images?: Array<string | TranscriptImageAttachment>;
  files?: GalleryFile[];
  originals?: AttachmentOriginals;
  message?: MessageAttachmentContext;
  eager?: boolean;
  beneath?: boolean;
  photoStrip?: "square" | "oriented";
  alignEnd?: boolean;
  className?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const [selected, setSelected] = useState<{ image: PreviewImage; items: PreviewImage[] } | null>(null);
  const items = useMemo(() => {
    const seen = new Set<string>();
    const result: GalleryItem[] = [];
    for (const reference of images) {
      const path = typeof reference === "string" ? reference : reference.path;
      const key = fileIdentity(path);
      if (seen.has(key)) continue;
      seen.add(key);
      const image = typeof reference === "string" || reference.private
        ? previewImage(path, typeof reference === "string" ? undefined : reference.name)
        : null;
      const source = originalOf(originals, path);
      if (image) result.push({ key, source, kind: "image", image });
      else result.push({ key, source, kind: "file", file: typeof reference === "string" ? { path, name: attachmentBasename(path) } : reference });
    }
    for (const file of files) {
      const key = fileIdentity(file.path);
      if (seen.has(key)) continue;
      seen.add(key);
      const trusted = Boolean(message && (file.private || file.linked));
      const source = originalOf(originals, file.path);
      if (trusted && message && file.imageRef) {
        const src = messageImagePreviewUrl(message, file.imageRef.index, file.imageRef.asset);
        result.push({ key, source, kind: "image", image: { src, name: file.name, downloadUrl: src, downloadName: file.name }, fallback: file });
        continue;
      }
      result.push({ key, source, kind: trusted && isVideoAttachment(file.path) ? "video" : trusted && isAudioAttachment(file.path) ? "audio" : "file", file });
    }
    return result;
  }, [images, files, originals, message]);
  const reveal = useRevealOriginalMenu();
  if (!items.length) return null;
  const limit = beneath ? BENEATH_LIMIT : 4;
  const shown = expanded ? items : items.slice(0, limit);
  const media = shown.filter((item) => item.kind === "image" || item.kind === "video");
  const compactMedia = media.length > 0 && (photoStrip !== undefined || media.every((item) => item.kind === "video"));
  const documents = shown.filter((item) => item.kind === "file" || item.kind === "audio");
  const previews = items.flatMap((item) => item.kind === "image" ? [item.image] : []);
  const label = items.length === 1 ? t("attach.gallerySingle") : t("attach.galleryCount", { count: items.length });
  const dialog = selected && previews.some((image) => image.src === selected.image.src) && (
    <AttachmentPreviewDialog image={selected.image} images={selected.items} initialIndex={selected.items.findIndex((image) => image.src === selected.image.src)} onClose={() => setSelected(null)} />
  );

  if (beneath) {
    const thumbs = shown.filter((item) => item.kind === "image");
    const videos = shown.filter((item) => item.kind === "video");
    const rest = shown.filter((item) => item.kind === "file" || item.kind === "audio");
    return (
      <section aria-label={label} className={cn("mt-2.5 flex max-w-full flex-col items-start gap-2 text-start whitespace-normal", className)}>
        {thumbs.length > 0 && (
          <div className="flex max-w-full flex-wrap gap-2">
            {thumbs.map((item) => item.kind === "image" && (
              <div key={item.key} className="min-w-0 max-w-full" {...reveal.targetProps(item.source)}>
                <AttachmentThumbnail key={item.image.src} image={item.image} fallback={item.fallback && <AttachedFileChip file={item.fallback} linked={item.fallback.linked} message={message} compact />} eager={eager} gallery={previews} onPreview={(items) => setSelected({ image: item.image, items })} className="h-24 w-auto max-w-48 rounded-bui-window border-0" />
              </div>
            ))}
          </div>
        )}
        {videos.length > 0 && message && (
          <div className="flex max-w-full flex-wrap gap-2">
            {videos.map((item) => item.kind === "video" && (
              <span key={`${message.threadId}:${message.messageId}:${item.key}`} className="contents" {...reveal.targetProps(item.source)}><VideoAttachment layout="beneath" file={item.file} message={message} /></span>
            ))}
          </div>
        )}
        {(rest.length > 0 || items.length > limit) && (
          <div className="flex max-w-full flex-wrap items-start gap-1.5">
            {rest.map((item) => item.kind === "audio" && message
              ? <span key={`${message.threadId}:${message.messageId}:${item.key}`} className="contents" {...reveal.targetProps(item.source)}><AudioAttachment file={item.file} message={message} /></span>
              : item.kind === "file" && <span key={item.key} className="contents" {...reveal.targetProps(item.source)}><AttachedFileChip file={item.file} linked={item.file.linked} message={message} compact /></span>)}
            {items.length > limit && (
              <BuiButton variant="text" onClick={() => setExpanded(!expanded)} aria-expanded={expanded} className="px-2.5 py-1 text-[13px]">
                {expanded ? t("attach.showLess") : t("attach.moreCount", { count: items.length - limit })}
              </BuiButton>
            )}
          </div>
        )}
        {dialog}{reveal.menu}
      </section>
    );
  }

  return (
    <section aria-label={label} className={cn("mb-1 max-w-full space-y-1.5 text-start whitespace-normal", compactMedia && !documents.length ? "w-fit" : "mb-1.5 w-[min(34rem,88vw)] md:w-[min(34rem,70vw)]", className)}>
      {media.length > 0 && (
        <div className={cn("max-w-full gap-2", compactMedia ? cn("flex flex-wrap", alignEnd && "justify-end") : cn("grid", media.length === 1 ? "grid-cols-1" : "grid-cols-2"))}>
          {media.map((item) => item.kind === "image" ? (
            <div key={item.key} className="min-w-0 max-w-full" {...reveal.targetProps(item.source)}>
              <AttachmentThumbnail key={item.image.src} image={item.image} fallback={item.fallback && <AttachedFileChip file={item.fallback} linked={item.fallback.linked} message={message} compact />} eager={eager} gallery={previews} onPreview={(items) => setSelected({ image: item.image, items })} layout={photoStrip} className={cn("max-h-72 max-w-full border-0 bg-transparent", !photoStrip && "rounded-bui-window")} />
            </div>
          ) : item.kind === "video" && message ? (
            <span key={`${message.threadId}:${message.messageId}:${item.key}`} className="contents" {...reveal.targetProps(item.source)}><VideoAttachment layout={photoStrip} file={item.file} message={message} /></span>
          ) : null)}
        </div>
      )}
      {documents.length > 0 && (
        <div className={cn("flex flex-col gap-1.5", alignEnd ? "items-end" : "items-start")}>
          {documents.map((item) => item.kind === "audio" && message
            ? <span key={`${message.threadId}:${message.messageId}:${item.key}`} className="contents" {...reveal.targetProps(item.source)}><AudioAttachment file={item.file} message={message} /></span>
            : item.kind === "file" && <span key={item.key} className="contents" {...reveal.targetProps(item.source)}><AttachedFileChip file={item.file} linked={item.file.linked} message={message} className="max-w-full rounded-bui-card border-bui-line/25 bg-transparent" /></span>)}
        </div>
      )}
      {items.length > limit && (
        <BuiButton variant="text" onClick={() => setExpanded(!expanded)} aria-expanded={expanded} className={cn("inline-flex min-h-8 items-center gap-1 px-2 text-[12px]", alignEnd && "ms-auto")}>
          {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          {expanded ? t("attach.showLess") : t("attach.showMore", { count: items.length - limit })}
        </BuiButton>
      )}
      {dialog}{reveal.menu}
    </section>
  );
}
