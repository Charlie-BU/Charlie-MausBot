import { useLayoutEffect } from "react";

export function usePhoneViewport(enabled: boolean) {
  useLayoutEffect(() => {
    if (!enabled) return;
    const root = document.getElementById("root");
    if (!root) return;
    const viewport = window.visualViewport;
    let frame = 0;
    root.dataset.phoneViewport = "";

    let lastHeight = "";
    let lastTop = "";
    let lastKeyboard = false;
    const sync = () => {
      if (viewport && viewport.height > 0 && Math.abs(viewport.scale - 1) <= 0.01) {
        const nextHeight = `${viewport.height}px`;
        const nextTop = `${Math.max(0, viewport.offsetTop)}px`;
        const nextKeyboard = viewport.height < window.innerHeight - 1;
        if (nextHeight !== lastHeight) { root.style.setProperty("--phone-height", nextHeight); lastHeight = nextHeight; }
        if (nextTop !== lastTop) { root.style.setProperty("--phone-top", nextTop); lastTop = nextTop; }
        if (nextKeyboard !== lastKeyboard) { root.toggleAttribute("data-phone-keyboard", nextKeyboard); lastKeyboard = nextKeyboard; }
      } else {
        if (lastHeight) { root.style.removeProperty("--phone-height"); lastHeight = ""; }
        if (lastTop) { root.style.removeProperty("--phone-top"); lastTop = ""; }
        if (lastKeyboard) { delete root.dataset.phoneKeyboard; lastKeyboard = false; }
      }
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(sync);
    };
    sync();
    viewport?.addEventListener("resize", schedule);
    viewport?.addEventListener("scroll", schedule);
    window.addEventListener("resize", schedule);
    window.addEventListener("pageshow", schedule);
    return () => {
      cancelAnimationFrame(frame);
      viewport?.removeEventListener("resize", schedule);
      viewport?.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("pageshow", schedule);
      delete root.dataset.phoneViewport;
      root.style.removeProperty("--phone-height");
      root.style.removeProperty("--phone-top");
      delete root.dataset.phoneKeyboard;
    };
  }, [enabled]);
}
