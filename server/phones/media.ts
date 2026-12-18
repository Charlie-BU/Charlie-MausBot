import { randomBytes } from "node:crypto";
import { lstat, mkdir, open, realpath, stat } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import { basename, join } from "node:path";

import { IMAGE_MAX_BYTES } from "../attachments.ts";
import { botFileLocation, containedBy, PageBundleError, readContained, type BotFolders } from "../pages/bundle.ts";

export const PHONE_UPLOAD_MAX_BYTES = 4 * 1024 * 1024;
export const PHONE_SAVE_MAX_BYTES = IMAGE_MAX_BYTES;

export type PhoneImageMime = "image/jpeg" | "image/png" | "image/webp" | "image/gif" | "image/heic";

const VISION_MIMES: ReadonlySet<PhoneImageMime> = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const EXT_BY_MIME: Record<PhoneImageMime, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/heic": "heic",
};

export function detectPhoneImageMime(bytes: Buffer): PhoneImageMime | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) return "image/png";
  if (bytes.length >= 6) {
    const head = bytes.subarray(0, 6).toString("ascii");
    if (head === "GIF87a" || head === "GIF89a") return "image/gif";
  }
  if (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "WEBP"
  ) return "image/webp";
  if (bytes.length >= 12 && bytes.subarray(4, 8).toString("ascii") === "ftyp") {
    const brand = bytes.subarray(8, 12).toString("ascii");
    if (["heic", "heix", "hevc", "hevx", "mif1", "msf1"].includes(brand)) return "image/heic";
  }
  return null;
}

type DownloadTicket = { kind: "download"; phoneKey: string; bytes: Buffer; mime: PhoneImageMime; filename: string };
type UploadTicket = { kind: "upload"; phoneKey: string; uploaded: { bytes: Buffer; mime: PhoneImageMime } | null };
type MediaTicket = DownloadTicket | UploadTicket;

export class PhoneMediaStore {
  private readonly tickets = new Map<string, MediaTicket>();

  private mintToken(): string {
    return randomBytes(16).toString("hex");
  }

  async prepareDownload(
    phoneKey: string,
    requestedPath: string,
    folders?: BotFolders,
  ): Promise<{ ok: true; token: string; mime: PhoneImageMime; filename: string; bytes: number } | { ok: false; error: string }> {
    if (!folders) return { ok: false, error: "This conversation has no working folder to read images from." };
    let target: string;
    let containingRoot: string;
    try {
      ({ target, root: containingRoot } = await botFileLocation(requestedPath, folders));
    } catch (error) {
      if (error instanceof PageBundleError) {
        return {
          ok: false,
          error: error.status === 403
            ? "Only image files inside your working folder can be saved to the phone."
            : `Nothing was found at ${requestedPath.slice(0, 200)}.`,
        };
      }
      throw error;
    }
    const info = await stat(target).catch(() => null);
    if (!info?.isFile()) return { ok: false, error: "An image must be a file, not a folder." };
    if (info.size === 0) return { ok: false, error: "The image file is empty." };
    if (info.size > PHONE_SAVE_MAX_BYTES) {
      return { ok: false, error: `${requestedPath.slice(0, 200)} is over ${Math.round(PHONE_SAVE_MAX_BYTES / 1024 / 1024)} MB.` };
    }
    const bytes = await readContained(target, containingRoot);
    if (!bytes) return { ok: false, error: "The image file moved while it was being read." };
    const mime = detectPhoneImageMime(bytes);
    if (!mime) return { ok: false, error: `${requestedPath.slice(0, 200)} is not a supported image (JPEG, PNG, WebP, GIF or HEIC).` };
    const token = this.mintToken();
    const filename = basename(target);
    this.tickets.set(token, { kind: "download", phoneKey, bytes, mime, filename });
    return { ok: true, token, mime, filename, bytes: bytes.length };
  }

  getDownload(phoneKey: string, token: string): { bytes: Buffer; mime: PhoneImageMime; filename: string } | null {
    const entry = this.tickets.get(token);
    if (!entry || entry.kind !== "download" || entry.phoneKey !== phoneKey) return null;
    return { bytes: entry.bytes, mime: entry.mime, filename: entry.filename };
  }

  prepareUpload(phoneKey: string): string {
    const token = this.mintToken();
    this.tickets.set(token, { kind: "upload", phoneKey, uploaded: null });
    return token;
  }

  putUpload(
    phoneKey: string,
    token: string,
    bytes: Buffer,
  ): { ok: true; mime: PhoneImageMime; bytes: number } | { ok: false; status: number; error: string } {
    const entry = this.tickets.get(token);
    if (!entry || entry.kind !== "upload" || entry.phoneKey !== phoneKey) {
      return { ok: false, status: 404, error: "Upload ticket expired or not found." };
    }
    if (entry.uploaded !== null) {
      return { ok: false, status: 409, error: "This photo upload ticket was already used." };
    }
    if (bytes.length === 0) return { ok: false, status: 400, error: "Empty image upload." };
    if (bytes.length > PHONE_UPLOAD_MAX_BYTES) return { ok: false, status: 413, error: "Photo exceeds 4 MB upload limit." };
    const mime = detectPhoneImageMime(bytes);
    if (!mime || !VISION_MIMES.has(mime)) {
      return { ok: false, status: 415, error: "Upload must be JPEG, PNG, WebP or GIF." };
    }
    entry.uploaded = { bytes, mime };
    return { ok: true, mime, bytes: bytes.length };
  }

  takeUpload(token: string): { bytes: Buffer; mime: PhoneImageMime } | null {
    const entry = this.tickets.get(token);
    if (!entry || entry.kind !== "upload") return null;
    const uploaded = entry.uploaded;
    entry.uploaded = null;
    return uploaded;
  }

  async saveToWorkspace(
    uploaded: { bytes: Buffer; mime: PhoneImageMime },
    photoId: string,
    folders?: BotFolders,
  ): Promise<string | null> {
    if (!folders) return null;
    const { roots, vmWorkspace } = await folders();
    const candidateBase = vmWorkspace ?? roots[0];
    if (!candidateBase) return null;
    const canonicalBase = await realpath(candidateBase).catch(() => null);
    if (!canonicalBase) return null;
    const subdir = join(canonicalBase, "phone-photos");
    await mkdir(subdir, { recursive: true });
    const dirInfo = await lstat(subdir).catch(() => null);
    if (!dirInfo || dirInfo.isSymbolicLink() || !dirInfo.isDirectory()) return null;
    const canonicalDir = await realpath(subdir).catch(() => null);
    if (!canonicalDir || !containedBy(canonicalBase, canonicalDir)) return null;
    const stem = photoId.replace(/[^A-Za-z0-9_-]+/g, "").slice(0, 24) || "photo";
    const ext = EXT_BY_MIME[uploaded.mime];
    const filename = `${stem}-${randomBytes(4).toString("hex")}.${ext}`;
    const dest = join(canonicalDir, filename);
    const handle = await open(dest, "wx", 0o600);
    try {
      await handle.writeFile(uploaded.bytes);
    } finally {
      await handle.close();
    }
    return `phone-photos/${filename}`;
  }

  revoke(token: string): void {
    this.tickets.delete(token);
  }

  clear(): void {
    this.tickets.clear();
  }
}

export function readMediaBytes(req: IncomingMessage, limit = PHONE_UPLOAD_MAX_BYTES): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let bytes = 0;
    let done = false;
    const fail = (status: number, message: string) => {
      if (done) return;
      done = true;
      reject(Object.assign(new Error(message), { status }));
    };
    req.on("data", (chunk) => {
      if (done) return;
      const buf = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
      bytes += buf.length;
      if (bytes > limit) return fail(413, "body too large");
      chunks.push(buf);
    });
    req.on("end", () => {
      if (done) return;
      done = true;
      resolve(Buffer.concat(chunks));
    });
    req.on("error", (err) => fail(400, err instanceof Error ? err.message : String(err)));
  });
}
