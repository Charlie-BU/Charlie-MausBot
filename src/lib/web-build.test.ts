// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { beginDraftSend, changeDraftAttachmentPending, clearReplyDraft, draftsReadyForReload, rememberReplyDraft, setDraft, setDraftAttachments } from "./drafts";
import { watchWebBuild } from "./web-build";

const reload = vi.fn();
const script = () => new Response("export {}", { headers: { "content-type": "text/javascript" } });
const page = (hash: string) => new Response(`<script type="module" crossorigin src="/assets/index-${hash}.js"></script>`, { headers: { "content-type": "text/html" } });
const request = vi.fn(async (url: string) => url === "/" ? page("new") : script());
let stop: (() => void) | undefined;
const tick = () => vi.advanceTimersByTimeAsync(1100);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", request);
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value) });
  sessionStorage.clear();
  const tag = document.createElement("script");
  tag.type = "module";
  tag.setAttribute("src", "/assets/index-old.js");
  vi.spyOn(document, "querySelector").mockReturnValueOnce(tag);
  stop = watchWebBuild(reload);
});

afterEach(() => {
  stop?.();

  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("checks on resume, ignores the same entry, and limits repeated reloads", async () => {
  request.mockResolvedValueOnce(page("old"));
  await tick();
  expect(reload).not.toHaveBeenCalled();
  window.dispatchEvent(new Event("pageshow"));
  document.dispatchEvent(new Event("visibilitychange"));
  await tick();
  expect(reload).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledTimes(3);
  stop?.();
  const next = document.createElement("script"); next.setAttribute("src", "/assets/index-old.js");
  vi.mocked(document.querySelector).mockReturnValueOnce(next);
  stop = watchWebBuild(reload);
  await tick();
  expect(reload).toHaveBeenCalledTimes(1);
});

it("does not reload offline, on network failure, or if a missing script returns the SPA", async () => {
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  await tick();
  expect(request).not.toHaveBeenCalled();
  online.mockReturnValue(true);
  request.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(page("new")).mockResolvedValueOnce(page("fallback"));
  for (const name of ["online", "focus"]) {
    window.dispatchEvent(new Event(name));
    await tick();
    expect(reload).not.toHaveBeenCalled();
  }
  window.dispatchEvent(new Event("online"));
  await tick();
  expect(reload).toHaveBeenCalledOnce();
});

it("flushes and verifies unsent text across conversations before reloading", async () => {
  request.mockImplementationOnce(async () => {
    setDraft(localStorage, "bot:a", "还未发送");
    setDraft(localStorage, "group:b", "保留第二条");
    return page("new");
  });
  await tick();
  expect(JSON.parse(localStorage.getItem("omb-drafts")!)).toMatchObject({ "bot:a": "还未发送", "group:b": "保留第二条" });
  expect(reload).toHaveBeenCalledOnce();
});

it("keeps a memory-only draft when storage is full", async () => {
  const write = vi.spyOn(localStorage, "setItem").mockImplementation(() => { throw new Error("quota"); });
  setDraft(localStorage, "bot:a", "新内容");
  await tick();
  expect(draftsReadyForReload()).toBe(false);
  expect(reload).not.toHaveBeenCalled();
  write.mockRestore();
  expect(draftsReadyForReload()).toBe(true);
});

it("waits for sends, uploads, attachments and reply targets", async () => {
  const done = beginDraftSend();
  await tick();
  expect(reload).not.toHaveBeenCalled();
  done();
  changeDraftAttachmentPending("bot:a", true);
  expect(draftsReadyForReload()).toBe(false);
  changeDraftAttachmentPending("bot:a", false);
  setDraftAttachments(localStorage, "bot:a", [{ kind: "image", id: "1", path: "", name: "upload.png", size: 4, mime: "image/png", uploading: true }]);
  expect(draftsReadyForReload()).toBe(false);
  setDraftAttachments(localStorage, "bot:a", []);
  rememberReplyDraft("thread", { id: "1", role: "user", kind: "text", text: "hello", at: 1 });
  expect(draftsReadyForReload()).toBe(false);
  clearReplyDraft("thread");
  await vi.advanceTimersByTimeAsync(30_000);
  expect(reload).toHaveBeenCalledOnce();
});

it("checks again after downloading the new script and cancels on disconnect", async () => {
  request.mockResolvedValueOnce(page("new")).mockImplementationOnce(async () => {
    const input = document.createElement("textarea"); document.body.append(input); input.focus();
    return script();
  });
  await tick();
  expect(request).toHaveBeenCalledTimes(2);
  expect(reload).not.toHaveBeenCalled();
  stop?.();
  await vi.advanceTimersByTimeAsync(310_000);
  expect(request).toHaveBeenCalledTimes(2);
});

it("waits for an open dialog but ignores the closed command palette", async () => {
  const palette = document.createElement("dialog");
  palette.setAttribute("role", "dialog");
  document.body.append(palette);
  palette.open = true;
  await tick();
  expect(reload).not.toHaveBeenCalled();
  palette.open = false;
  await vi.advanceTimersByTimeAsync(30_000);
  expect(reload).toHaveBeenCalledOnce();
});

it("does not reload when the server disconnects during the check", async () => {
  request.mockImplementationOnce(async () => {
    stop?.();
    return page("new");
  });
  await tick();
  expect(reload).not.toHaveBeenCalled();
  expect(request).toHaveBeenCalledTimes(1);
});

it("preserves a draft if another tab changed its stored copy", async () => {
  setDraft(localStorage, "group:g", "这边的草稿");
  expect(draftsReadyForReload()).toBe(true);
  localStorage.setItem("omb-drafts", JSON.stringify({ "group:g": "另一份草稿" }));
  await tick();
  expect(reload).not.toHaveBeenCalled();
});
