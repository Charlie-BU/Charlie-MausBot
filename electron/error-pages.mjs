import path from "node:path";
import { pathToFileURL } from "node:url";
import nativeText from "./native-text.cjs";

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

const escapeText = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

function around(template, name) {
  const at = template.indexOf(`{${name}}`);
  return at < 0 ? [template, ""] : [template.slice(0, at), template.slice(at + name.length + 2)];
}

/** The page the main window shows when the background server never came up, in `text`'s language. */
/** `keepTrying`: this computer is an always-on home, so the app tries again by itself; the page says so in one line. */
export function buildErrorPage({ allPortsOccupied, logDir, keepTrying = false }, text = nativeText.englishText) {
  const serverLogPath = path.join(logDir, "server.log");
  const serverLogHref = pathToFileURL(serverLogPath).href;
  const reason = text.t(allPortsOccupied ? "native.dialog.serverFailed.portsTaken" : "native.dialog.serverFailed.slow");
  const [before, after] = around(text.t("native.dialog.serverFailed.keepsHappening"), "log");
  return (
    "data:text/html;charset=utf-8," +
    encodeURIComponent(
      `<style>:root{color-scheme:light dark;--bg:#fafafb;--ink:#111318;--muted:#5c616c}@media(prefers-color-scheme:dark){:root{--bg:#090a0c;--ink:#eff0f3;--muted:#979ca6}}</style><body style="margin:0;display:flex;align-items:center;justify-content:center;height:100vh;background:var(--bg);color:var(--ink);font:14px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',system-ui,sans-serif;-webkit-font-smoothing:antialiased"><div style="text-align:center;max-width:360px;padding:24px"><div style="font-size:36px">🐭</div><h2 style="font-weight:600;margin:12px 0 6px">${escapeText(text.t("native.dialog.serverFailed.title"))}</h2><p style="color:var(--muted);line-height:1.5">${escapeHtml(reason)} ${escapeText(before)}<a target="_blank" rel="noopener" href="${serverLogHref}" style="color:var(--ink)">${escapeHtml(serverLogPath)}</a>${escapeText(after)}</p>${keepTrying ? `<p style="color:var(--muted);line-height:1.5">${escapeText(text.t("native.dialog.serverFailed.keepTrying"))}</p>` : ""}</div></body>`,
    )
  );
}

/**
 * The box shown when the packaged server did not start at launch, after the fallback to the default data folder: it
 * started and then stopped answering (`retried`), or it never started. Returns true when the app should quit.
 */
export function showBootFailure(dialog, t, { retried, folder }) {
  if (retried) dialog.showErrorBox(t("native.boot.unhealthy.title"), t("native.boot.unhealthy.body", { folder }));
  else dialog.showErrorBox(t("native.boot.failed.title"), t("native.boot.failed.body", { folder }));
  return !retried;
}

/** The page the live-desktop viewer shows when it cannot open, in `text`'s language. */
export function desktopViewerErrorPage(message, retryUrl, text = nativeText.englishText) {
  return (
    "data:text/html;charset=utf-8," +
    encodeURIComponent(`<!doctype html><html lang="${escapeText(text.intlTag())}"><meta name="color-scheme" content="light dark"><title>${escapeText(text.t("native.viewer.title"))}</title>
      <style>:root{color-scheme:light dark;--bg:#fafafb;--ink:#111318;--muted:#5c616c;--cta-bg:#111318;--cta-ink:#fafafb}@media(prefers-color-scheme:dark){:root{--bg:#090a0c;--ink:#eff0f3;--muted:#979ca6;--cta-bg:#eff0f3;--cta-ink:#090a0c}}</style>
      <body style="margin:0;display:grid;place-items:center;height:100vh;background:var(--bg);color:var(--ink);font:14px -apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;-webkit-font-smoothing:antialiased">
        <main style="max-width:420px;padding:32px;text-align:center"><h2 style="margin:0 0 10px;font-size:18px;font-weight:600;letter-spacing:-0.012em">${escapeText(text.t("native.viewer.heading"))}</h2>
        <p style="margin:0 0 20px;color:var(--muted);line-height:1.5">${escapeText(message)}</p>
        <a href="${escapeText(retryUrl)}" target="_blank" rel="noreferrer" style="display:inline-block;border-radius:8px;background:var(--cta-bg);color:var(--cta-ink);padding:8px 14px;text-decoration:none;font-weight:500;font-size:13px">${escapeText(text.t("native.viewer.open"))}</a></main>
      </body></html>`)
  );
}
