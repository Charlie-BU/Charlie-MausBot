import { BuiButton, BuiIconButton } from "@/beautiful";
import { useEffect, useState } from "react";
import { ArrowDown, PackageOpen, RefreshCw, Sparkles, X } from "lucide-react";
import { updaterMessage, useUpdaterState } from "@/lib/updater";
import { productName } from "../lib/brand";
import { t } from "@/lib/i18n";
import { NoticeToast } from "./NoticeCard";

// electron-updater surfaces failures as a whole HTTP dump (status line, every header, stack trace).
function friendlyError(message?: string): string {
  if (!message) return t("update.banner.somethingWrong");
  if (/cannot find .*\.yml|404/i.test(message))
    return t("update.banner.noRelease");
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|net::/i.test(message))
    return t("update.banner.offline");
  return message.split("\n")[0].slice(0, 140);
}

type UpdateBannerProps = {
  sidebarIndicator?: boolean;
};

/** Said once, the first time the person looks at the window after the app updated itself while they were away. */
function UpdatedLine({ version, onSeen }: { version: string; onSeen: () => void }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (shown) return;
    const look = () => {
      if (document.visibilityState === "visible" && document.hasFocus()) setShown(true);
    };
    look();
    window.addEventListener("focus", look);
    document.addEventListener("visibilitychange", look);
    return () => {
      window.removeEventListener("focus", look);
      document.removeEventListener("visibilitychange", look);
    };
  }, [shown]);
  return shown ? <NoticeToast text={t("update.updatedItself", { app: productName(), version })} onDone={onSeen} /> : null;
}

export function UpdateBanner({ sidebarIndicator = false }: UpdateBannerProps) {
  const s = useUpdaterState();
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [pending, setPending] = useState<"install" | "check" | null>(null);
  const status = s?.status;
  useEffect(() => setPending(null), [status]);

  if (s?.updated && ["idle", "checking", "downloading", "preparing"].includes(s.status)) {
    return <UpdatedLine version={s.updated} onSeen={() => void window.ogb?.updater?.seen?.().catch(() => {})} />;
  }
  if (!s || s.status === "idle" || s.status === "checking" || s.status === "downloading" || s.status === "preparing") return null;
  if (sidebarIndicator && (s.status === "available" || s.status === "downloaded" || s.status === "installing")) return null;
  const key = `${s.status}:${s.version ?? ""}`;
  if (dismissed === key) return null;
  const updater = window.ogb!.updater!;

  const installing = s.status === "installing";
  // Ubuntu system packages can't be swapped under a running app: the command is copied and a terminal opens.
  const handoff = s.installMode === "handoff";
  const dmg = s.installMode === "dmg";

  const title =
    s.status === "available"
      ? t("update.banner.available", { app: productName(), version: s.version ?? "" })
      : s.status === "downloaded"
        ? t("update.banner.ready", { app: productName(), version: s.version ?? "" })
        : installing
          ? dmg
            ? t("settings.updates.openingInstaller")
            : handoff
              ? t("settings.updates.openingTerminal")
              : t("settings.updates.restarting")
          : s.status === "handed-off"
            ? t("update.banner.finishInTerminal")
            : t("update.banner.failed");
  const subtitle =
    s.status === "available"
      ? t("update.card.availableNote")
      : s.status === "downloaded"
        ? dmg
          ? t("update.card.dmgNote", { app: productName() })
          : handoff
            ? t("update.banner.copyCommand")
            : s.installsByItself
              ? t("update.card.idleNote", { app: productName() })
              : t("update.banner.restartToFinish")
        : installing
          ? dmg
            ? t("settings.updates.openingInstaller")
            : handoff
              ? t("update.banner.copying")
              : updaterMessage(s) || t("update.banner.reopening", { app: productName() })
          : s.status === "handed-off"
            ? `${updaterMessage(s) ? `${updaterMessage(s)} ` : ""}${s.terminalOpened ? t("update.banner.copiedOpened") : t("update.banner.copiedPaste")}`
            : s.retryable === false
              ? t("update.banner.quitReopen", { error: friendlyError(updaterMessage(s, { restart: false })?.split(" Quit and reopen ")[0]), app: productName() })
              : friendlyError(updaterMessage(s));

  return (
    <div className="bui-flyout animate-panel-in fixed bottom-4 left-[calc(var(--rail-beside,0px)_+_1rem)] z-50 w-[308px] p-3.5">
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-bui-control bg-bui-inset text-bui-ink shadow-bui-hairline">
          <Sparkles size={14} strokeWidth={1.75} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[13.5px] font-semibold text-bui-ink">{title}</div>
          <div className="mt-0.5 text-[12.5px] leading-[18px] text-bui-muted" title={subtitle}>
            {subtitle}
          </div>
        </div>
        {!installing && (
          <BuiIconButton
            size="xs"
            label={t("update.banner.dismiss")}
            title={t("update.banner.dismiss")}
            onClick={() => setDismissed(key)}
            icon={<X size={14} />}
          />
        )}
      </div>

      {s.status === "handed-off" && s.command && (
        <code className="mt-2.5 block overflow-x-auto rounded-bui-control bg-bui-inset px-2.5 py-1.5 font-mono text-[12px] whitespace-pre text-bui-muted shadow-bui-hairline">
          {s.command}
        </code>
      )}

      {installing && (
        <div className="mt-3 flex gap-2">
          <BuiButton loading disabled block size="sm">
            {t(dmg ? "settings.updates.openingInstaller" : handoff ? "settings.updates.opening" : "settings.updates.restartingShort")}
          </BuiButton>
        </div>
      )}

      {!installing && (
        <div className="mt-3 flex gap-2">
          {s.status === "available" && (
            <BuiButton
              variant="primary"
              size="sm"
              loading={pending === "install"}
              disabled={pending !== null}
              icon={<ArrowDown size={13} />}
              className="flex-1"
              onClick={() => {
                setPending("install");
                void updater.download?.();
              }}
            >
              {t(pending === "install" ? "settings.updates.startingDownload" : "settings.updates.download")}
            </BuiButton>
          )}
          {s.status === "downloaded" && (
            <BuiButton
              variant="primary"
              size="sm"
              loading={pending === "install"}
              disabled={pending !== null}
              icon={dmg || handoff ? <PackageOpen size={13} /> : <RefreshCw size={13} />}
              className="flex-1"
              onClick={() => {
                setPending("install");
                void updater.install();
              }}
            >
              {pending === "install"
                ? t(dmg ? "settings.updates.openingInstaller" : handoff ? "settings.updates.opening" : "settings.updates.restartingShort")
                : t(dmg ? "settings.updates.openInstaller" : handoff ? "settings.updates.install" : "update.card.restart")}
            </BuiButton>
          )}
          {s.status === "error" && s.retryable !== false && (
            <BuiButton
              size="sm"
              loading={pending === "check"}
              disabled={pending !== null}
              className="flex-1"
              onClick={() => {
                setPending("check");
                void updater.check();
              }}
            >
              {t(pending === "check" ? "common.checking" : "update.card.tryAgain")}
            </BuiButton>
          )}
          <BuiButton
            variant="ghost"
            size="sm"
            disabled={pending !== null}
            onClick={() => setDismissed(key)}
          >
            {t(s.status === "handed-off" || s.retryable === false ? "update.banner.dismiss" : "update.card.later")}
          </BuiButton>
        </div>
      )}
    </div>
  );
}
