import { BuiAction, BuiButton, BuiModal, BuiTextField, useBuiScope } from "@/beautiful";
import { useEffect, useRef, useState } from "react";
import { overlayPortal as createPortal } from "@/components/ModalPresence";
import { ArrowDown, ArrowUp, CheckCheck, Folder, MoreHorizontal, Pencil, Plus } from "lucide-react";
import { useStore, type Bot, type BotProject } from "@/state/store";
import { cn } from "@/lib/cn";
import { useHeldMenuMotion } from "./MenuMotion";
import { t } from "@/lib/i18n";

const FOLDER_EMOJI = ["📁", "💼", "🏠", "📬", "💡", "🚀", "🎨", "🧪", "📚", "🌱", "⭐", "🛠️"];

export function FolderIcon({ emoji, size = 13 }: { emoji?: string; size?: number }) {
  return emoji ? <span aria-hidden="true" className="inline-flex shrink-0 items-center justify-center leading-none" style={{ width: size, fontSize: size }}>{emoji}</span>
    : <Folder aria-hidden="true" size={size} className="shrink-0" />;
}

export function navigateThreadMenu(event: React.KeyboardEvent<HTMLDivElement>) {
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
  event.preventDefault();
  const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not([disabled])"));
  const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
  const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
    : (index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
  buttons[next]?.focus();
}

export function FolderActions({ project, canMoveUp, canMoveDown, canMarkRead, saving, menu, onMenuChange, onEdit, onMove, onMarkRead }: {
  project: BotProject;
  canMoveUp: boolean;
  canMoveDown: boolean;
  canMarkRead: boolean;
  saving: boolean;
  menu: { left: number; top: number } | null;
  onMenuChange: (menu: { left: number; top: number } | null) => void;
  onEdit: () => void;
  onMove: (direction: -1 | 1, onSaved: () => void) => void;
  onMarkRead: (onSaved: () => void) => void;
}) {
  const scope = useBuiScope("bui-flyout fixed z-50 w-[220px] max-w-[calc(100vw-16px)] p-1");
  const actionRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const close = () => { onMenuChange(null); actionRef.current?.focus(); };
  useEffect(() => {
    if (saving && menu) menuRef.current?.querySelector<HTMLButtonElement>("button:not([disabled])")?.focus();
  }, [saving, menu]);
  useEffect(() => {
    if (!menu) return;
    menuRef.current?.querySelector<HTMLButtonElement>("button:not([disabled])")?.focus();
    const outside = (event: MouseEvent) => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target) && !actionRef.current?.contains(event.target)) onMenuChange(null);
    };
    window.addEventListener("mousedown", outside);
    return () => window.removeEventListener("mousedown", outside);
  }, [menu]);
  const move = (direction: -1 | 1) => onMove(direction, close);
  const motion = useHeldMenuMotion(menu);
  const shown = motion.value;
  const position = shown && {
    left: Math.max(8, Math.min(shown.left, window.innerWidth - 228)),
    top: Math.max(8, Math.min(shown.top, window.innerHeight - 180)),
  };
  return <>
    <BuiAction kind="icon" ref={actionRef} className="size-6 opacity-0 focus-visible:opacity-100 group-hover/folder:opacity-100 max-md:opacity-70 touch:opacity-70 aria-expanded:opacity-100" aria-label={t("folder.actions", { name: project.name })} title={t("folder.actions", { name: project.name })} aria-haspopup="menu" aria-expanded={Boolean(menu)}
      onClick={(event) => { if (menu) { close(); return; } const rect = event.currentTarget.getBoundingClientRect(); onMenuChange({ left: rect.left, top: rect.bottom + 4 }); }}><MoreHorizontal size={13} /></BuiAction>
    {motion.shown && position && createPortal(<div ref={menuRef} role="menu" aria-label={t("folder.actions", { name: project.name })} aria-busy={saving || undefined} data-thread-overlay style={position}
      {...scope} className={cn(scope.className, motion.className)} {...motion.exitProps}
      onMouseDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); } else navigateThreadMenu(event); }}>
      <BuiAction kind="row" role="menuitem" onClick={() => { close(); onEdit(); }}><Pencil size={16} />{t("folder.settings")}</BuiAction>
      <BuiAction kind="row" role="menuitem" disabled={!canMarkRead || saving} onClick={() => onMarkRead(close)}><CheckCheck size={16} />{t("folder.markRead")}</BuiAction>
      <BuiAction kind="row" role="menuitem" disabled={!canMoveUp || saving} onClick={() => move(-1)}><ArrowUp size={16} />{t("folder.moveUp")}</BuiAction>
      <BuiAction kind="row" role="menuitem" disabled={!canMoveDown || saving} onClick={() => move(1)}><ArrowDown size={16} />{t("folder.moveDown")}</BuiAction>
    </div>, document.body)}
  </>;
}

export function BotProjectDialog({ bot, project, onClose, onCreated }: {
  bot: Bot;
  project?: BotProject;
  onClose: () => void;
  onCreated?: (project: BotProject) => void;
}) {
  const { dispatch } = useStore();
  const [name, setName] = useState(project?.name ?? "");
  const [emoji, setEmoji] = useState(project?.emoji ?? "");
  const [choosingIcon, setChoosingIcon] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const iconRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (!saving && error) nameRef.current?.focus(); }, [saving, error]);
  useEffect(() => () => {
    if (document.activeElement === document.body) {
      document.querySelector<HTMLElement>(`[data-sidebar-bot-row="${CSS.escape(bot.id)}"]`)?.focus();
    }
  }, [bot.id]);

  return createPortal(
    <div className="contents" data-thread-overlay onMouseDown={event => event.stopPropagation()}>
      <BuiModal inline open layout="confirm" busy={saving} allowCloseWhileBusy onClose={onClose}
        title={t(project ? "folder.settings" : "folder.create")} closeLabel={t("folder.close")}>
        <form onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim() || saving) return;
          setSaving(true);
          setError(null);
          const onError = (message: string) => { setSaving(false); setError(message); };
          if (project) {
            dispatch({ type: "updateProject", botId: bot.id, projectId: project.id, patch: { name: name.trim(), emoji: emoji.trim() || null }, onSaved: onClose, onError });
          } else {
            dispatch({ type: "createProject", botId: bot.id, name: name.trim(), emoji: emoji.trim() || null, onError,
              onCreated: (created) => { onCreated?.(created); onClose(); } });
          }
        }}>
          <label className="block text-[12px] text-bui-muted">{t("folder.name")}
            <BuiTextField ref={nameRef} aria-invalid={!!error} value={name} maxLength={80} disabled={saving} onChange={(event) => setName(event.target.value)}
              className="mt-1.5 w-full" />
          </label>
          <BuiButton size="sm" ref={iconRef} disabled={saving} aria-label={t("folder.icon")} aria-expanded={choosingIcon} onClick={() => setChoosingIcon((open) => !open)}
            className="mt-3"><FolderIcon emoji={emoji} size={18} />{t("folder.icon")}</BuiButton>
          {choosingIcon && <div className="mt-2 rounded-bui-control border border-bui-line bg-bui-inset p-3"
            onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setChoosingIcon(false); iconRef.current?.focus(); } }}>
            <p className="mb-2 text-[12px] text-bui-muted">{t("folder.emojiHint")}</p>
            <div className="flex flex-wrap gap-1">
              <BuiAction kind="icon" className="size-8 bg-bui-surface text-[16px] aria-pressed:shadow-bui-card aria-pressed:ring-1 aria-pressed:ring-bui-ink" disabled={saving} aria-label={t("folder.defaultIcon")} aria-pressed={!emoji} onClick={() => setEmoji("")}><FolderIcon size={18} /></BuiAction>
              {FOLDER_EMOJI.map((icon) => <BuiAction kind="icon" key={icon} disabled={saving} aria-label={icon} aria-pressed={emoji === icon} onClick={() => setEmoji(icon)}>{icon}</BuiAction>)}
            </div>
            <label className="mt-2 block text-[12px] text-bui-muted">{t("folder.emoji")}
              <BuiTextField value={emoji} disabled={saving} maxLength={64} onChange={(event) => setEmoji(event.target.value)} className="mt-1 w-full" />
            </label>
          </div>}
          <p className="mt-2 text-[12px] leading-relaxed text-bui-muted">{t("folder.detail", { name: bot.name })}</p>
          {error && <p role="alert" className="mt-3 text-[12px] text-bui-danger">{error}</p>}
          <div className="mt-5 flex justify-end gap-2">
            <BuiButton variant="ghost" onClick={onClose}>{t("common.cancel")}</BuiButton>
            <BuiButton variant="primary" htmlType="submit" disabled={!name.trim() || saving}>{t(saving ? "folder.saving" : project ? "folder.save" : "folder.create")}</BuiButton>
          </div>
        </form>
        {project && <div className="mt-4 border-t border-bui-line pt-3">
          {deleting ? <>
            <p className="text-[12px] leading-relaxed text-bui-muted">{t("folder.deleteBody")}</p>
            <div className="mt-2 flex items-center gap-3">
              <BuiAction kind="inline" disabled={saving} onClick={() => {
                setSaving(true); setError(null);
                dispatch({ type: "deleteProject", botId: bot.id, projectId: project.id, onDeleted: onClose, onError: (message) => { setSaving(false); setError(message); } });
              }} className="text-bui-danger">{t("folder.deleteConfirm")}</BuiAction>
              <BuiAction kind="inline" onClick={() => setDeleting(false)}>{t("common.cancel")}</BuiAction>
            </div>
          </> : <BuiAction kind="inline" disabled={saving} onClick={() => setDeleting(true)} className="text-bui-danger">{t("folder.delete")}</BuiAction>}
        </div>}
      </BuiModal>
    </div>, document.body,
  );
}

export function NewThreadButton({ bot, className, compact = false, onCreated }: { bot: Bot; className?: string; compact?: boolean; onCreated?: () => void }) {
  const { dispatch } = useStore();
  const projects = bot.projects ?? [];
  const currentProject = projects.find((project) => project.id === bot.tasks?.find((task) => task.threadId === bot.threadId)?.projectId);
  return <BuiAction kind="custom" aria-label={t("task.newShort")} title={currentProject ? t("task.newIn", { name: currentProject.name }) : t("task.newShort")}
    onClick={() => {
      dispatch({ type: "newTask", botId: bot.id, ...(currentProject ? { projectId: currentProject.id } : {}) });
      onCreated?.();
    }}
    className={cn("flex min-w-0 items-center gap-2 rounded-bui-control px-2.5 text-left text-[12px] text-bui-muted interaction:bg-bui-hover hover:text-bui-ink", compact ? "py-1 @max-4xl/chathead:h-[30px] @max-4xl/chathead:px-2" : "py-2", className)}>
    <Plus aria-hidden="true" size={12} /><span className={cn("truncate", compact && "@max-4xl/chathead:hidden")}>{t("task.newShort")}</span>
  </BuiAction>;
}
