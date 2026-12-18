import { READS, takesForeground } from "./lent-screen-presence.mjs";
import { LENT_SCREEN_TOOLS } from "./lent-screen-tools.mjs";
import nativeText from "./native-text.cjs";

export const SCREEN_ACTION_ASK_TIMEOUT_MS = 40_000;

export function screenActionDeclinedText(name) {
  return `The person did not allow ${name} on this computer, so it was not performed. Do not retry it without asking them first.`;
}

export function createScreenApproval({
  mode = () => "background-auto",
  presence,
  ask = null,
  timeoutMs = SCREEN_ACTION_ASK_TIMEOUT_MS,
}) {
  return {
    async check(name, args, signal) {
      if (typeof name !== "string" || !LENT_SCREEN_TOOLS.has(name)) {
        return `${String(name).slice(0, 100)} is not part of lent apps and screen`;
      }
      const current = typeof mode === "function" ? mode() : mode;
      if (current !== "confirm-foreground" && current !== "ask-every") {
        return presence.refusal(name, args);
      }
      const needsAsk = current === "ask-every" ? !READS.has(name) : takesForeground(name, args);
      if (!needsAsk) return null;
      if (typeof ask !== "function" || signal?.aborted) return screenActionDeclinedText(name);

      const timeout = new AbortController();
      const timer = setTimeout(() => timeout.abort(), timeoutMs);
      timer.unref?.();
      const combined = signal ? AbortSignal.any([signal, timeout.signal]) : timeout.signal;
      try {
        const allowed = await ask({ name, args }, combined);
        return allowed === true && !combined.aborted ? null : screenActionDeclinedText(name);
      } catch {
        return screenActionDeclinedText(name);
      } finally {
        clearTimeout(timer);
      }
    },
    acted(name, args) {
      presence.acted(name, args);
    },
  };
}

export function createScreenActionAsk({ dialog, window, platform = process.platform, t = nativeText.englishText.t }) {
  const openWindow = () => {
    const win = window?.();
    return win && !win.isDestroyed() ? win : null;
  };
  return async ({ name }, signal) => {
    if (signal?.aborted) return false;
    const action = typeof name === "string" && LENT_SCREEN_TOOLS.has(name) ? name : "action";
    const options = {
      type: "question",
      message: t("native.lentAction.title", { action }),
      detail: t("native.lentAction.detail", { action }),
      buttons: [t("native.lentAction.allowOnce"), t("native.lentAction.deny")],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
      signal,
    };
    // Electron 43 runs a message box without a window synchronously on macOS, where `signal` cannot close it.
    const parent = platform === "darwin" ? openWindow() : null;
    if (platform === "darwin" && !parent) return false;
    if (parent && !parent.isVisible()) parent.show();
    const { response } = await (parent ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options));
    return !signal?.aborted && response === 0;
  };
}
