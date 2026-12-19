// A pinned web page shown in place of the chat, like Team map. The page is
// framed with a sandbox and no referrer; a page that refuses framing (or
// never loads) falls back to a button that opens it in the browser.
// A pinned chat page (a bot's show_html page) is fetched from the server and
// framed exactly as the chat frames it.
import { BuiAction, BuiButton, useBuiScope } from "@/beautiful";
import { FrameLoading } from "./published-apps/FrameLoading";
import { TOOL_PAGE_TITLE, ToolPageActions, ToolPageHeader } from "./ToolPageShell";
import { ExternalLink, GlobeLock, PinOff, RotateCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { openExternalLink } from "@/lib/app-links";
import { t } from "@/lib/i18n";
import { SITE_FRAME_SANDBOX } from "@/lib/published-apps";
import { setWebPanels, useWebPanels } from "@/lib/web-panel-preferences";
import { isAppOrigin, type PinnedChatPage, type WebPanel } from "@/lib/web-panels";
import { api } from "@/state/api";
import { useStore, type Bot } from "@/state/store";
import type { AppDocument } from "../../shared/app";
import { AppDocumentError, fetchAppDocument } from "./app/app-api";
import { AppFrame, type AppFrameHandle } from "./app/AppFrame";
import { AppPlaceholder } from "./app/AppChrome";

const LOAD_TIMEOUT_MS = 10_000;

export function WebPanelPage() {
  const { state, dispatch } = useStore();
  const scope = useBuiScope("bui-tool-page");
  const panels = useWebPanels();
  const panel = panels.find((entry) => entry.id === state.webPanelId);
  const [reloads, setReloads] = useState(0);
  const [status, setStatus] = useState<"loading" | "loaded" | "failed">("loading");
  const [refusedUrl, setRefusedUrl] = useState<string>();

  // A removed panel leaves nothing to show: go back to the conversation.
  useEffect(() => {
    if (!panel) dispatch({ type: "showChat" });
  }, [panel, dispatch]);

  useEffect(() => {
    setStatus("loading");
    const timer = setTimeout(() => setStatus((current) => (current === "loading" ? "failed" : current)), LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [panel?.url, reloads]);

  // The browser fires load on a frame it refused, so only the page's headers, read by the server, tell.
  useEffect(() => {
    const url = panel?.url;
    if (!url) return;
    const check = new AbortController();
    api<{ framing?: string }>(`/api/web-panels/framing?url=${encodeURIComponent(url)}&origin=${encodeURIComponent(window.location.origin)}`, { background: true, signal: check.signal })
      .then(({ framing }) => {
        if (!check.signal.aborted) setRefusedUrl(framing === "blocked" ? url : undefined);
      }, () => undefined);
    return () => check.abort();
  }, [panel?.url, reloads]);

  if (!panel) return null;
  if (panel.page) return <PinnedChatPageView key={panel.id} panel={panel} page={panel.page} panels={panels} />;
  const refused = refusedUrl === panel.url;
  const openInBrowser = () => void openExternalLink(panel.url).catch(() => undefined);

  return (
    <main {...scope} aria-label={panel.name}>
      <ToolPageHeader backLabel={t("automations.back")} onBack={() => dispatch({ type: "showChat" })}>
        <h1 className={`${TOOL_PAGE_TITLE} min-w-16 flex-1 truncate`} title={panel.url}>{panel.name}</h1>
        <ToolPageActions>
          <BuiAction kind="icon"
            aria-label={t("webPanels.page.reload")}
            title={t("webPanels.page.reload")}
            onClick={() => setReloads((n) => n + 1)}
          >
            <RotateCw size={16} />
          </BuiAction>
          <BuiButton size="sm" onClick={openInBrowser}>
            <ExternalLink size={14} />
            {t("webPanels.page.openInBrowser")}
          </BuiButton>
        </ToolPageActions>
      </ToolPageHeader>
      {refused || status === "failed" || isAppOrigin(panel.url, window.location.origin) ? (
        <div role="status" className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-auto p-6 text-center">
          <GlobeLock aria-hidden="true" size={26} className="text-bui-muted" />
          <p className="text-[14px] font-medium text-bui-ink">{t("webPanels.page.cantEmbed")}</p>
          <p className="max-w-sm text-[13px] text-bui-muted">{refused ? t("webPanels.page.refusedBody", { site: new URL(panel.url).host }) : t("webPanels.page.cantEmbedBody")}</p>
          <BuiButton variant="primary" size="sm" onClick={openInBrowser}>
            {t("webPanels.page.openInBrowser")}
          </BuiButton>
        </div>
      ) : (
        <div className="relative flex min-h-0 flex-1 flex-col">
          {status === "loading" && <FrameLoading />}
          <iframe
            key={`${panel.id}:${reloads}`}
            src={panel.url}
            title={panel.name}
            sandbox={SITE_FRAME_SANDBOX}
            referrerPolicy="no-referrer"
            onLoad={() => setStatus("loaded")}
            onError={() => setStatus("failed")}
            className="min-h-0 w-full flex-1 border-0 bg-bui-page"
          />
        </div>
      )}
    </main>
  );
}

type PageLoad = { doc: AppDocument } | { failure: string };

/** The page's current version when its chat is loaded in the app ("" when it isn't): a bot replacing the page, or a
 * live folder it watches changing, updates this, and the pinned view fetches the new page, as the chat does. */
function storedPageVersion(bots: readonly Bot[] | undefined, page: PinnedChatPage): string {
  const bot = bots?.find((candidate) => candidate.id === page.botId);
  if (!bot || bot.threadId !== page.threadId) return "";
  const app = bot.messages.find((message) => message.id === page.messageId)?.app;
  return app ? `${app.doc}:${app.rev ?? 0}` : "";
}

function PinnedChatPageView({ panel, page, panels }: { panel: WebPanel; page: PinnedChatPage; panels: readonly WebPanel[] }) {
  const { state, dispatch } = useStore();
  const scope = useBuiScope("bui-tool-page");
  // Only a new stored version means the page changed: while its chat is not loaded (switching threads) it stays put.
  const stored = storedPageVersion(state.bots, page);
  const [version, setVersion] = useState(stored);
  if (stored && stored !== version) setVersion(stored);
  const [reloads, setReloads] = useState(0);
  const [load, setLoad] = useState<PageLoad | null>(null);
  const handle = useRef<AppFrameHandle | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoad(null);
    fetchAppDocument(page.threadId, page.messageId, controller.signal).then(
      (doc) => { if (!controller.signal.aborted) setLoad({ doc }); },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setLoad({ failure: error instanceof AppDocumentError && !error.failure.offline ? error.failure.error : t("app.strip.offline") });
      },
    );
    return () => controller.abort();
  }, [page.threadId, page.messageId, reloads, version]);

  const unpin = () => setWebPanels(panels.filter((entry) => entry.id !== panel.id));

  return (
    <main {...scope} aria-label={panel.name} data-pinned-page={page.messageId}>
      <ToolPageHeader backLabel={t("automations.back")} onBack={() => dispatch({ type: "showChat" })}>
        <h1 className={`${TOOL_PAGE_TITLE} min-w-16 flex-1 truncate`} title={panel.name}>{panel.name}</h1>
        <ToolPageActions>
          <BuiAction kind="icon"
            aria-label={t("webPanels.page.reload")}
            title={t("webPanels.page.reload")}
            onClick={() => setReloads((n) => n + 1)}
          >
            <RotateCw size={16} />
          </BuiAction>
          <BuiButton size="sm" onClick={unpin}>
            <PinOff size={14} />
            {t("chat.preview.unpin")}
          </BuiButton>
        </ToolPageActions>
      </ToolPageHeader>
      {load && "doc" in load ? (
        <div className="relative min-h-0 flex-1">
          <AppFrame
            doc={load.doc}
            botId={page.botId}
            threadId={page.threadId}
            title={panel.name}
            height={600}
            handle={handle}
            onHeight={() => {}}
            onProblem={() => {}}
            onTeardownRequested={() => dispatch({ type: "showChat" })}
            fill
          />
        </div>
      ) : load ? (
        <div role="alert" className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-[14px] font-medium text-bui-ink">{t("webPanels.page.pageGone")}</p>
          <p className="max-w-sm text-[13px] text-bui-muted">{load.failure}</p>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 items-center justify-center">
          <AppPlaceholder height={120} loading />
        </div>
      )}
    </main>
  );
}
