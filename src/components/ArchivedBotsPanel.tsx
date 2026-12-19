import { BuiButton, BuiModal } from "@/beautiful";
import { useEffect, useState } from "react";
import { Archive, Loader2, Trash2 } from "lucide-react";
import { t } from "@/lib/i18n";
import { useShowThreads } from "@/lib/thread-preferences";
import { api, openBot, useStore, type Bot } from "@/state/store";

import { BotAvatar } from "./Avatar";
import { archivableChief } from "./bot-archive";
import { ConfirmDialog } from "./ConfirmDialog";

export type BotConfirmKind = "archive" | "delete";

/** `chief`: deleting a Chief of Staff, whose chats hold the team's whole setup, which archiving it would keep. */
export function botConfirmCopy(kind: BotConfirmKind, name: string, chief = false) {
  return kind === "archive"
    ? {
        title: t("sidebar.confirm.archiveTitle", { name }),
        body: t("sidebar.confirm.archiveBody", { name }),
        confirmLabel: t("sidebar.bot.archive"),
        tone: "neutral" as const,
      }
    : {
        title: t("sidebar.confirm.deleteTitle", { name }),
        body: t(chief ? "sidebar.confirm.deleteChiefBody" : "sidebar.confirm.deleteBody", { name }),
        confirmLabel: t("common.delete"),
        tone: "danger" as const,
      };
}

/** The dialog that asks before a bot is archived or deleted; deleting a Chief of Staff offers to archive it instead. */
export function botConfirmProps(confirm: { kind: BotConfirmKind; bot: Bot } | null, bots: readonly Bot[], act: {
  archive: (bot: Bot) => void;
  remove: (bot: Bot) => void;
  archiveInstead: (chief: Bot) => void;
}) {
  const chief = confirm?.kind === "delete" ? archivableChief(bots, confirm.bot.id) : undefined;
  return {
    open: confirm !== null,
    ...(confirm ? botConfirmCopy(confirm.kind, confirm.bot.name, Boolean(chief)) : botConfirmCopy("archive", "")),
    icon: confirm?.kind === "delete" ? <Trash2 size={18} /> : <Archive size={18} />,
    alternative: chief ? { label: t("sidebar.confirm.archiveInstead"), onClick: () => act.archiveInstead(chief) } : undefined,
    onConfirm: () => {
      if (!confirm) return;
      if (confirm.kind === "archive") act.archive(confirm.bot);
      else act.remove(confirm.bot);
    },
  };
}

export function archivedDeleteAllCopy() {
  return {
    title: t("sidebar.archived.deleteAllTitle"),
    body: t("sidebar.archived.deleteAllBody"),
    confirmLabel: t("sidebar.archived.deleteAll"),
    tone: "danger" as const,
  };
}

export function ArchivedBotRow({
  bot,
  restoring,
  deleting,
  disabled,
  onRestore,
  onDelete,
}: {
  bot: Bot;
  restoring: boolean;
  deleting: boolean;
  disabled: boolean;
  onRestore: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2 py-3 @min-[355px]/archive:grid-cols-[auto_minmax(0,1fr)_auto]">
      <BotAvatar bot={bot} state="happy" size={36} animated={false} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[14px] font-medium text-bui-ink">{bot.name}</div>
        <div className="mt-0.5 truncate text-[13px] text-bui-muted">{bot.title || t("sidebar.archived.botFallback")}</div>
      </div>
      <div className="col-start-2 flex flex-wrap items-center gap-1 @min-[355px]/archive:col-start-auto">
        <BuiButton size="sm"
          onClick={onRestore}
          disabled={disabled || deleting || restoring}
        >
          {restoring && <Loader2 size={13} className="animate-spin" />}
          {t("sidebar.archived.restore")}
        </BuiButton>
        <BuiButton variant="ghost" danger size="sm"
          onClick={onDelete}
          disabled={disabled || deleting || restoring}
          aria-label={t("sidebar.archived.deleteAria", { name: bot.name })}
        >
          {deleting ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
          {t("common.delete")}
        </BuiButton>
      </div>
    </div>
  );
}

export function ArchivedBotsPanel({
  open = true,
  bots,
  onClose,
  onRestored,
}: {
  open?: boolean;
  bots: Bot[];
  onClose: () => void;
  onRestored: (message: string) => void;
}) {
  const { state, dispatch } = useStore();
  const showThreads = useShowThreads();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [restoringAll, setRestoringAll] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<Bot | "all" | null>(null);
  const [error, setError] = useState("");
  const deleting = bots.some((bot) => Boolean(state.deletingBots[bot.id]));
  const locked = restoringAll || Boolean(busyId) || deleting || Boolean(pendingDelete);

  useEffect(() => {
    if (open && bots.length === 0) onClose();
  }, [open, bots.length, onClose]);

  const restore = async (bot: Bot) => {
    setBusyId(bot.id);
    setError("");
    try {
      const response = await api(`/api/bots/${bot.id}`, {
        method: "PATCH",
        body: JSON.stringify({ hidden: false }),
      });
      dispatch({ type: "botPatched", bot: response.bot });
      openBot(dispatch, response.bot, showThreads);
      onRestored(t("sidebar.archived.restored", { name: bot.name }));
      if (bots.length === 1) onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusyId(null);
    }
  };

  const restoreAll = async () => {
    setRestoringAll(true);
    setError("");
    try {
      const responses = await Promise.all(
        bots.map((bot) =>
          api(`/api/bots/${bot.id}`, {
            method: "PATCH",
            body: JSON.stringify({ hidden: false }),
          }),
        ),
      );
      for (const response of responses) dispatch({ type: "botPatched", bot: response.bot });
      const first = responses[0]?.bot;
      if (first) openBot(dispatch, first, showThreads);
      onRestored(
        bots.length === 1
          ? t("sidebar.archived.restoredOne")
          : t("sidebar.archived.restoredMany", { count: bots.length }),
      );
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setRestoringAll(false);
    }
  };

  return <>
    <BuiModal open={open} width="min(600px, 100%)" title={t("sidebar.archived.title")}
      onClose={onClose} closeLabel={t("sidebar.archived.close")} busy={locked}
      footer={<>
        <span className="me-auto text-[12px] tabular-nums text-bui-muted">{t("sidebar.archived.count", { count: bots.length })}</span>
        {bots.length > 0 && <BuiButton size="sm" danger variant="ghost" disabled={locked}
          onClick={() => setPendingDelete("all")}>
          <Trash2 size={14} aria-hidden />{t("sidebar.archived.deleteAll")}
        </BuiButton>}
        {bots.length > 1 && <BuiButton size="sm" loading={restoringAll} disabled={locked}
          onClick={() => void restoreAll()}>{t("sidebar.archived.restoreAll")}</BuiButton>}
      </>}>
      <p className="mb-2 text-[13px] text-bui-muted">{t("sidebar.archived.subtitle")}</p>
      <div className="@container/archive divide-y divide-bui-soft">
        {bots.map(bot => <ArchivedBotRow key={bot.id} bot={bot} restoring={busyId === bot.id}
          deleting={Boolean(state.deletingBots[bot.id])} disabled={locked} onRestore={() => void restore(bot)}
          onDelete={() => setPendingDelete(bot)} />)}
      </div>
      {error && <p role="alert" className="mt-3 break-words text-[13px] text-bui-danger">{error}</p>}
    </BuiModal>
      <ConfirmDialog
        open={open && pendingDelete !== null}
        {...(pendingDelete === "all"
          ? archivedDeleteAllCopy()
          : botConfirmCopy("delete", pendingDelete?.name ?? ""))}
        icon={<Trash2 size={18} />}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (!pendingDelete) return;
          const target = pendingDelete;
          setPendingDelete(null);
          if (target === "all") {
            for (const bot of bots) dispatch({ type: "deleteBot", botId: bot.id });
            return;
          }
          dispatch({ type: "deleteBot", botId: target.id });
        }}
      />
  </>;
}
