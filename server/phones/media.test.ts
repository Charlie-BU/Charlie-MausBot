import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { BotRecord } from "../store.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { createPhoneHost } from "./host.ts";
import { PhoneJobs } from "./jobs.ts";
import { detectPhoneImageMime, PhoneMediaStore } from "./media.ts";
import { PhoneRegistry } from "./registry.ts";
import type { PhoneToolResult } from "./tools.ts";

const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const WEBP_BYTES = Buffer.concat([Buffer.from("RIFF"), Buffer.from([0x10, 0, 0, 0]), Buffer.from("WEBPVP8 ")]);
const HEIC_BYTES = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypheic"), Buffer.alloc(8)]);

const dirs: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0)) await removeTempDir(dir);
});

describe("PhoneMediaStore and photo MCP media bridge", () => {
  it("sniffs JPEG, PNG, WebP and HEIC headers and rejects disguised text", () => {
    expect(detectPhoneImageMime(JPEG_BYTES)).toBe("image/jpeg");
    expect(detectPhoneImageMime(PNG_BYTES)).toBe("image/png");
    expect(detectPhoneImageMime(WEBP_BYTES)).toBe("image/webp");
    expect(detectPhoneImageMime(HEIC_BYTES)).toBe("image/heic");
    expect(detectPhoneImageMime(Buffer.from("not an image"))).toBeNull();
  });

  it("isolates download tickets to the bot's working folder and the owning phone key", async () => {
    const root = mkdtempSync(join(tmpdir(), "omb-phone-media-"));
    dirs.push(root);
    const workspace = join(root, "workspace");
    const outside = join(root, "outside");
    mkdirSync(workspace, { recursive: true });
    mkdirSync(outside, { recursive: true });
    writeFileSync(join(workspace, "poster.png"), PNG_BYTES);
    writeFileSync(join(workspace, "fake.png"), "<html>not png</html>");
    writeFileSync(join(outside, "secret.png"), PNG_BYTES);

    const folders = async () => ({ roots: [workspace], vmWorkspace: null });
    const media = new PhoneMediaStore();

    const escaped = await media.prepareDownload("companion:p1", "../outside/secret.png", folders);
    expect(escaped.ok).toBe(false);
    if (!escaped.ok) expect(escaped.error).toMatch(/working folder/);

    const disguised = await media.prepareDownload("companion:p1", "fake.png", folders);
    expect(disguised.ok).toBe(false);
    if (!disguised.ok) expect(disguised.error).toMatch(/supported image/);

    const valid = await media.prepareDownload("companion:p1", "poster.png", folders);
    expect(valid.ok).toBe(true);
    if (!valid.ok) throw new Error(valid.error);
    expect(media.getDownload("companion:other", valid.token)).toBeNull();
    expect(media.getDownload("companion:p1", valid.token)?.bytes).toEqual(PNG_BYTES);
    media.revoke(valid.token);
    expect(media.getDownload("companion:p1", valid.token)).toBeNull();
  });

  it("attaches an MCP image content block and saves to workspace on PHONE_GET_PHOTO, and streams PHONE_SAVE_PHOTO", async () => {
    const dir = mkdtempSync(join(tmpdir(), "omb-phone-photo-host-"));
    dirs.push(dir);
    const workspace = join(dir, "workspace");
    mkdirSync(workspace, { recursive: true });
    writeFileSync(join(workspace, "generated.jpg"), JPEG_BYTES);

    const registry = new PhoneRegistry(join(dir, "phones.json"));
    const jobs = new PhoneJobs();
    const media = new PhoneMediaStore();
    const chief = { id: "chief", name: "MausBot", color: "teal", chiefOfStaff: true } as BotRecord;
    const turn = { botId: "chief", threadId: "t1", generation: "g1" };
    registry.register("companion:iphone", "owner", {
      installId: "inst-photo-0001",
      name: "Charlie's iPhone",
      platform: "ios",
      appVersion: "1.0",
      timeZone: "Asia/Shanghai",
      capabilities: { photos: "full", shortcuts: "enabled" },
    });

    const host = createPhoneHost({
      registry,
      jobs,
      media,
      dataDir: dir,
      bot: () => chief,
      turnOwner: () => "owner",
      inRoom: () => false,
      appendMessage: () => {},
      active: () => true,
    });
    const folders = async () => ({ roots: [workspace], vmWorkspace: null });

    const getCall = host.handle(
      { method: "tools/call", params: { name: "PHONE_GET_PHOTO", arguments: { id: "IMG_0042", saveToWorkspace: true } } },
      turn,
      () => {},
      folders,
    );
    const getJob = await jobs.poll("companion:iphone");
    expect(getJob?.tool).toBe("PHONE_GET_PHOTO");
    const uploadPath = String(getJob?.arguments.uploadPath ?? "");
    const uploadToken = uploadPath.split("/").pop()!;
    expect(jobs.lease("companion:iphone", getJob!.id)).toBe(true);
    expect(media.putUpload("companion:other", uploadToken, JPEG_BYTES).ok).toBe(false);
    expect(media.putUpload("companion:iphone", uploadToken, JPEG_BYTES)).toEqual({
      ok: true,
      mime: "image/jpeg",
      bytes: JPEG_BYTES.length,
    });
    jobs.complete("companion:iphone", getJob!.id, {
      ok: true,
      result: { photo: { id: "IMG_0042", width: 1280, height: 960 } },
    });

    const getResult = (await getCall) as PhoneToolResult;
    expect(getResult.isError).toBeUndefined();
    expect(getResult.content).toHaveLength(2);
    expect(getResult.content[1]).toEqual({
      type: "image",
      data: JPEG_BYTES.toString("base64"),
      mimeType: "image/jpeg",
    });
    const savedPath = String(getResult.structuredContent?.savedPath ?? "");
    expect(savedPath).toMatch(/^phone-photos\/IMG_0042-[0-9a-f]{8}\.jpg$/);
    expect(existsSync(join(workspace, savedPath))).toBe(true);
    expect(readFileSync(join(workspace, savedPath))).toEqual(JPEG_BYTES);
    expect(media.takeUpload(uploadToken)).toBeNull();

    const saveCall = host.handle(
      { method: "tools/call", params: { name: "PHONE_SAVE_PHOTO", arguments: { path: "generated.jpg", album: "MausBot" } } },
      turn,
      () => {},
      folders,
    );
    const saveJob = await jobs.poll("companion:iphone");
    expect(saveJob?.tool).toBe("PHONE_SAVE_PHOTO");
    expect(saveJob?.arguments.path).toBeUndefined();
    const assetToken = String(saveJob?.arguments.assetPath ?? "").split("/").pop()!;
    expect(media.getDownload("companion:iphone", assetToken)?.bytes).toEqual(JPEG_BYTES);
    expect(jobs.lease("companion:iphone", saveJob!.id)).toBe(true);
    jobs.complete("companion:iphone", saveJob!.id, { ok: true, result: { saved: true, id: "local-1" } });
    const saveResult = (await saveCall) as PhoneToolResult;
    expect(saveResult.isError).toBeUndefined();
    expect(media.getDownload("companion:iphone", assetToken)).toBeNull();
  });
});
