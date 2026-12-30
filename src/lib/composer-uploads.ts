import { appendDraftAttachments, replaceDraftAttachment } from "./drafts";
import {
  AttachError,
  handoffAttachmentImagePreview,
  imageAttachmentFromFile,
  mapWithConcurrency,
  MAX_CONCURRENT_UPLOADS,
  optimisticImageAttachment,
  releaseAttachmentImagePreview,
  type Attachment,
  type ImageAttachment,
} from "./composer-attachments";
import { randomUuid } from "./random-uuid";

type FailedUpload = {
  draftId: string;
  file: File;
  optimistic: ImageAttachment;
  uploadId: string;
};

const failedImageUploads = new Map<string, FailedUpload>();
const retryingIds = new Set<string>();
let resumeListenersAttached = false;

function isRetryableImageError(error: unknown): boolean {
  if (error instanceof AttachError) return false;
  const status = typeof error === "object" && error !== null && "status" in error
    ? Number((error as { status?: unknown }).status)
    : NaN;
  if (Number.isFinite(status) && status >= 400 && status < 500) {
    return status === 408 || status === 425 || status === 429;
  }
  return true;
}

function handleResumeEvent(): void {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
  void retryFailedDraftImages();
}

function syncResumeListeners(): void {
  if (typeof window === "undefined") return;
  if (failedImageUploads.size > 0 && !resumeListenersAttached) {
    window.addEventListener("online", handleResumeEvent);
    document?.addEventListener?.("visibilitychange", handleResumeEvent);
    resumeListenersAttached = true;
  } else if (failedImageUploads.size === 0 && resumeListenersAttached) {
    window.removeEventListener("online", handleResumeEvent);
    document?.removeEventListener?.("visibilitychange", handleResumeEvent);
    resumeListenersAttached = false;
  }
}

async function runImageUpload(entry: FailedUpload): Promise<Attachment | null> {
  const { draftId, file, optimistic, uploadId } = entry;
  try {
    const completed = await imageAttachmentFromFile(file, optimistic, uploadId);
    failedImageUploads.delete(optimistic.id);
    syncResumeListeners();
    if (!completed) {
      replaceDraftAttachment(draftId, optimistic.id, null);
      releaseAttachmentImagePreview(optimistic);
      return null;
    }
    handoffAttachmentImagePreview(completed.path, completed.previewUrl);
    if (!replaceDraftAttachment(draftId, optimistic.id, completed)) {
      releaseAttachmentImagePreview(completed);
    }
    return null;
  } catch (error) {
    if (isRetryableImageError(error)) {
      const reason = error instanceof Error ? error.message : "upload failed";
      const kept = replaceDraftAttachment(draftId, optimistic.id, {
        ...optimistic,
        uploading: false,
        failed: reason,
      });
      if (kept) {
        failedImageUploads.set(optimistic.id, entry);
        syncResumeListeners();
      } else {
        failedImageUploads.delete(optimistic.id);
        syncResumeListeners();
        releaseAttachmentImagePreview(optimistic);
      }
      throw error;
    }
    failedImageUploads.delete(optimistic.id);
    syncResumeListeners();
    replaceDraftAttachment(draftId, optimistic.id, null);
    releaseAttachmentImagePreview(optimistic);
    throw error;
  }
}

export async function uploadDraftImage(draftId: string, file: File): Promise<Attachment | null> {
  const optimistic = optimisticImageAttachment(file);
  if (!optimistic) return null;
  appendDraftAttachments(draftId, [optimistic]);
  return runImageUpload({ draftId, file, optimistic, uploadId: randomUuid() });
}

export async function retryDraftImage(id: string): Promise<Attachment | null> {
  const entry = failedImageUploads.get(id);
  if (!entry || retryingIds.has(id)) return null;
  retryingIds.add(id);
  failedImageUploads.delete(id);
  syncResumeListeners();
  const updated = replaceDraftAttachment(entry.draftId, id, {
    ...entry.optimistic,
    uploading: true,
    failed: undefined,
  });
  if (!updated) {
    retryingIds.delete(id);
    releaseAttachmentImagePreview(entry.optimistic);
    return null;
  }
  try {
    return await runImageUpload(entry);
  } finally {
    retryingIds.delete(id);
  }
}

export async function retryFailedDraftImages(): Promise<void> {
  const ids = Array.from(failedImageUploads.keys());
  if (!ids.length) return;
  await mapWithConcurrency(ids, MAX_CONCURRENT_UPLOADS, async (id) => {
    try {
      await retryDraftImage(id);
    } catch {
      // Keep failed chip for manual or subsequent online retry.
    }
  });
}

export function cancelDraftImage(id: string): void {
  failedImageUploads.delete(id);
  syncResumeListeners();
}
