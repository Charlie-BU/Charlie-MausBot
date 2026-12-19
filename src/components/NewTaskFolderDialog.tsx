import { BuiButton, BuiModal, BuiTextField } from "@/beautiful";
import { useEffect, useId, useRef, useState } from "react";
import { FolderOpen } from "lucide-react";
import { useStore, type Bot } from "@/state/store";
import { t } from "@/lib/i18n";

/** A pin is chosen while creating a thread, never by moving the working directory of an existing provider session. */
export function NewTaskFolderDialog({ bot, onClose, onReturnFocus }: { bot: Bot; onClose: () => void; onReturnFocus?: () => void }) {
  const { dispatch } = useStore();
  const [cwd, setCwd] = useState(bot.cwd ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const formId = useId();
  const input = useRef<HTMLInputElement>(null);
  const close = () => { if (!pending.current) onClose(); };
  const returnFocus = useRef(onReturnFocus);
  returnFocus.current = onReturnFocus;
  useEffect(() => () => { returnFocus.current?.(); }, []);
  useEffect(() => { if (!saving && error) input.current?.focus(); }, [saving, error]);

  return (
    <BuiModal open layout="confirm" onClose={close} busy={saving} closeLabel={t("common.close")}
      title={<><FolderOpen size={16} aria-hidden />{t("task.folder.new")}</>}
      ariaLabel={t("task.folder.new")} dataAttributes={{ "data-thread-overlay": "" }}
      footer={<>
        <BuiButton variant="ghost" disabled={saving} onClick={close}>{t("common.cancel")}</BuiButton>
        <BuiButton form={formId} htmlType="submit" loading={saving} variant="primary" disabled={!cwd.trim()}>
          {t(saving ? "task.folder.creating" : "task.newShort")}
        </BuiButton>
      </>}>
      <p id="new-task-folder-description" className="text-[13px] leading-relaxed text-bui-muted">{t("task.folder.detail")}</p>
      <form id={formId} onSubmit={(event) => {
        event.preventDefault();
        if (!cwd.trim() || pending.current) return;
        pending.current = true;
        setSaving(true);
        setError(null);
        const currentProject = bot.tasks?.find((task) => task.threadId === bot.threadId)?.projectId;
        const projectId = bot.projects?.find((project) => project.id === currentProject)?.id;
        dispatch({ type: "newTask", botId: bot.id, projectId, cwd: cwd.trim(), onCreated: onClose,
          onError: (message) => { pending.current = false; setSaving(false); setError(message); } });
      }}>
        <label className="mt-4 block text-[12px] text-bui-muted">{t("task.folder.path")}
          <BuiTextField ref={input} aria-invalid={!!error} value={cwd} disabled={saving} aria-describedby="new-task-folder-description" autoComplete="off" spellCheck={false}
            onChange={(event) => { setCwd(event.target.value); setError(null); }} placeholder={t("task.folder.placeholder")}
            className="mt-1 w-full font-mono" />
        </label>
        {error && <p role="alert" className="mt-2 text-[12px] text-bui-danger">{error}</p>}
      </form>
    </BuiModal>
  );
}
