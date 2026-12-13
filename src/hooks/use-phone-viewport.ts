import { useLayoutEffect } from "react";

function editing() {
  const field = document.activeElement;
  if (!(field instanceof HTMLElement) || field.closest("[inert],[hidden]")) return false;
  if (field.isContentEditable) return true;
  if (field instanceof HTMLTextAreaElement) return !field.readOnly && !field.disabled;
  return field instanceof HTMLInputElement && !field.readOnly && !field.disabled &&
    /^(text|search|tel|url|email|password|number)$/.test(field.type);
}

export function usePhoneViewport(enabled: boolean) {
  useLayoutEffect(() => {
    const root = document.getElementById("root");
    if (!enabled || !root) return;
    root.dataset.phoneViewport = "";
    const viewport = window.visualViewport;
    let frame = 0;
    let followUp = 0;
    let settled = 0;
    let watchdog = 0;

    function clear() {
      window.clearTimeout(watchdog);
      watchdog = 0;
      root!.style.removeProperty("--phone-height");
      root!.style.removeProperty("--phone-top");
      root!.removeAttribute("data-phone-keyboard");
    }

    const sync = () => {
      if (!viewport || document.hidden || !editing() || Math.abs(viewport.scale - 1) > 0.01 ||
          viewport.height <= 0 || window.innerHeight - viewport.height < 60) {
        clear();
        return;
      }
      const top = Math.max(0, Math.min(viewport.offsetTop, window.innerHeight - viewport.height));
      root.style.setProperty("--phone-height", `${viewport.height}px`);
      root.style.setProperty("--phone-top", `${top}px`);
      root.toggleAttribute("data-phone-keyboard", true);
      if (!watchdog) watchdog = window.setTimeout(() => { watchdog = 0; sync(); }, 1000);
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(sync);
    };
    const reconcile = () => {
      window.clearTimeout(followUp);
      window.clearTimeout(settled);
      if (document.hidden || !editing()) clear();
      schedule();
      followUp = window.setTimeout(sync, 120);
      settled = window.setTimeout(sync, 500);
    };
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    viewport?.addEventListener("resize", schedule, options);
    viewport?.addEventListener("scroll", schedule, options);
    for (const event of ["focusin", "focusout", "visibilitychange"]) document.addEventListener(event, reconcile, options);
    for (const event of ["resize", "orientationchange", "pageshow", "focus"]) window.addEventListener(event, reconcile, options);
    sync();
    return () => {
      listeners.abort();
      cancelAnimationFrame(frame);
      window.clearTimeout(followUp);
      window.clearTimeout(settled);
      clear();
      delete root.dataset.phoneViewport;
    };
  }, [enabled]);
}
