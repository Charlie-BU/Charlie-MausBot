import { mentionPicksFor } from "./mention-picks";
import { draftsReadyForReload } from "./drafts";
import { hasPointedChips } from "./pointed-chips";

const entry = /^\/assets\/index-[\w-]+\.js$/;
const lastReload = "omb-last-build-reload";
const blocked = () => document.querySelector(
  '[role="dialog"]:not(dialog),dialog[open],[data-recording="true"],input:focus,textarea:focus,[contenteditable="true"]:focus,iframe:focus',
) || hasPointedChips() || !draftsReadyForReload((id, text) => mentionPicksFor(id).ids(text).length > 0);

export function watchWebBuild(reload = () => location.reload()) {
  const current = document.querySelector('script[type="module"][src^="/assets/index-"]')?.getAttribute("src");
  if (!current || !entry.test(current)) return;
  let timer: ReturnType<typeof setTimeout>;
  let request: AbortController | undefined;
  let stopped = false;
  let idleAfter = 0;
  const visible = () => !stopped && document.visibilityState === "visible" && navigator.onLine !== false;
  function schedule(delay = 300_000) {
    clearTimeout(timer);
    if (visible()) timer = setTimeout(check, delay);
  }
  async function check() {
    if (!visible() || request) return;
    const controller = request = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12_000);
    const options: RequestInit = { cache: "no-store", redirect: "error", signal: controller.signal };
    let retry = 300_000;
    try {
      const last = Number(sessionStorage.getItem(lastReload));
      if (last && Date.now() - last < 300_000) return;
      const page = await fetch("/", options);
      if (!page.ok || !page.headers.get("content-type")?.includes("text/html")) return;
      const next = (await page.text()).match(/<script\b[^>]*\btype="module"[^>]*\bsrc="(\/assets\/index-[\w-]+\.js)"/)?.[1];
      if (!next || next === current || !visible()) return;
      retry = 30_000;
      if (Date.now() < idleAfter || blocked()) return;
      const script = await fetch(next, options);
      if (!script.ok || !script.headers.get("content-type")?.includes("javascript")) return;
      await script.arrayBuffer();
      if (!visible() || controller.signal.aborted || Date.now() < idleAfter || blocked()) return;
      sessionStorage.setItem(lastReload, String(Date.now()));
      stopped = true;
      reload();
    } catch {
      retry = 60_000;
    } finally {
      clearTimeout(timeout);
      request = undefined;
      schedule(retry);
    }
  }
  function resume() {
    if (!visible()) request?.abort();
    schedule(1000);
  }
  function editing() { idleAfter = Date.now() + 5000; }
  const events = ["pageshow", "online", "offline", "focus"];
  for (const name of events) window.addEventListener(name, resume);
  document.addEventListener("visibilitychange", resume);
  document.addEventListener("input", editing, true);
  resume();
  return () => {
    stopped = true;
    clearTimeout(timer);
    request?.abort();
    for (const name of events) window.removeEventListener(name, resume);
    document.removeEventListener("visibilitychange", resume);
    document.removeEventListener("input", editing, true);
  };
}
