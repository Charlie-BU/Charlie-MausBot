// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AttachmentGallery } from "./AttachmentGallery";

const message = { threadId: "thread-one", messageId: "message-two" };
const file = { path: "/workspace/trip.mov", name: "trip.mov", linked: true };
const url = `/api/threads/thread-one/messages/message-two/file?media=${"a".repeat(43)}`;

describe("chat video preview", () => {
  let root: Root, host: HTMLElement;
  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ url, mime: "video/quicktime", bytes: 300 * 1024 * 1024 }), {
      headers: { "content-type": "application/json", "x-openmausbot-media": "1" },
    })));
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function openVideo() {
    const button = host.querySelector<HTMLButtonElement>('button[aria-label="Preview trip.mov"]')!;
    button.focus();
    await act(async () => button.click());
    return document.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]')!;
  }

  it("matches square photos, opens outside the transcript, and stops on Escape", async () => {
    const images = [{ path: "/store/123e4567-e89b-42d3-a456-426614174000.png", name: "trip.png", private: true }];
    await act(async () => root.render(createElement(AttachmentGallery, { files: [file], images, message, photoStrip: "square", alignEnd: true })));
    expect(host.querySelectorAll('[class~="aspect-square"][class~="w-[min(150px,40vw)]"]')).toHaveLength(2);
    expect(host.querySelector("section")!.classList.contains("w-fit")).toBe(true);
    expect(host.querySelector("video")).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
    const dialog = await openVideo();
    expect(host.contains(dialog)).toBe(false);
    const player = dialog.querySelector("video")!;
    expect(player.hasAttribute("autoplay")).toBe(true);
    expect(player.controls).toBe(true);
    const pause = vi.spyOn(player, "pause");
    await act(async () => { player.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(pause).toHaveBeenCalled();
    expect(document.querySelector("[role=dialog]")).toBeNull();
  });

  it("aborts a pending video request when the backdrop is clicked", async () => {
    const pending = vi.fn((_input: string, _options: RequestInit) => new Promise<Response>(() => {}));
    vi.stubGlobal("fetch", pending);
    await act(async () => root.render(createElement(AttachmentGallery, { files: [file], message })));
    const dialog = await openVideo();
    const signal = pending.mock.calls[0]![1].signal!;
    expect(signal.aborted).toBe(false);
    await act(async () => dialog.click());
    expect(signal.aborted).toBe(true);
    expect(document.querySelector("[role=dialog]")).toBeNull();
  });

  it("retries in the same dialog, releases local video URLs on close and reopens cleanly", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("clip", { headers: { "content-type": "video/mp4" } }))
      .mockRejectedValueOnce(new Error("Offline")));
    vi.spyOn(URL, "createObjectURL").mockReturnValueOnce("blob:first").mockReturnValueOnce("blob:second");
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    await act(async () => root.render(createElement(AttachmentGallery, { files: [file], message })));
    const dialog = await openVideo();
    expect(dialog.querySelector("[role=alert]")?.textContent).toBe("Offline");
    const retry = [...dialog.querySelectorAll("button")].find(button => button.textContent === "Retry")!;
    await act(async () => retry.click());
    expect(dialog.querySelector("video")?.getAttribute("src")).toBe("blob:first");
    await act(async () => dialog.querySelector<HTMLButtonElement>('[aria-label="Close video preview"]')!.click());
    expect(revoke).toHaveBeenCalledWith("blob:first");
    expect(dialog.isConnected).toBe(false);
    expect((await openVideo()).querySelector("video")?.getAttribute("src")).toBe("blob:second");
    await act(async () => root.render(null));
    expect(revoke).toHaveBeenCalledWith("blob:second");
  });

  it("streams a large file, and when it will not play offers a download of the same link instead of a dead player", async () => {
    await act(async () => root.render(createElement(AttachmentGallery, { files: [file], message })));
    expect(fetch).not.toHaveBeenCalled();
    expect(host.textContent).not.toContain("25 MB");
    await openVideo();
    const video = document.querySelector("[role=dialog] video")!;
    expect(video.getAttribute("src")).toBe(url);

    await act(async () => { video.dispatchEvent(new Event("error")); });
    expect(document.querySelector("[role=dialog] video")).toBeNull();
    expect(document.querySelector("[role=dialog] [role=alert]")!.textContent).toBe("This video cannot be played here. You can still save a copy.");
    const download = document.querySelector<HTMLAnchorElement>('a[aria-label="Download trip.mov"]')!;
    expect(download.getAttribute("href")).toBe(url);
    expect(download.getAttribute("download")).toBe("trip.mov");
    expect(download.textContent).toBe("Download");
  });
});
