import { useLayoutEffect, useMemo, useRef, useState, type Dispatch, type DragEvent } from "react";
import { t } from "@/lib/i18n";
import { nextRename } from "@/lib/rename";
import type { Action, Bot } from "@/state/store";
import { moveBotsToSection, renameDepartment, useMayMoveBots } from "./bot-sections";

const BOT_DEPARTMENT_DRAG = "application/x-openmausbot-bot-department";
type DropTarget = { section: string } | { botId: string };
export type BotDepartmentDrag = {
  onDragStart(event: DragEvent<HTMLElement>): void;
  onDragOver(event: DragEvent<HTMLElement>): void;
  onDrop(event: DragEvent<HTMLElement>): void;
  onDragEnd(): void;
};

const NEW_DEPARTMENT = "\u0000new";

export type SectionNaming = { value: string; label: string; onCommit: (name: string) => void; onCancel: () => void };

type Naming = { kind: "new"; botIds: string[]; name: string } | { kind: "rename"; section: string };

export function useSidebarDepartmentNaming({ dispatch, bots, taken, enabled, onNamed, onRenamed, onError, onCancelled }: {
  dispatch: Dispatch<Action>;
  bots: Bot[];
  taken: string[];
  enabled: boolean;
  onNamed: (name: string) => void;
  onRenamed: (from: string, to: string) => void;
  onError: (message: string) => void;
  onCancelled: (section?: string) => void;
}) {
  const [naming, setNaming] = useState<Naming | null>(null);
  const mayMove = useMayMoveBots();
  const source = useRef<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [target, setTarget] = useState<DropTarget | null>(null);
  const canDrag = (bot: Bot | undefined) => enabled && mayMove && bot && !bot.hidden && !bot.pinned && !bot.chiefOfStaff && bot.section !== NEW_DEPARTMENT;
  const startNew = (botIds: string[]) => {
    const base = t("sidebar.section.newName");
    let name = base;
    for (let i = 2; taken.includes(name); i++) name = `${base} ${i}`;
    setNaming({ kind: "new", botIds, name });
  };
  const end = () => { source.current = null; setDragging(null); setTarget(null); };
  const accepts = (event: DragEvent<HTMLElement>) => event.dataTransfer.types.includes(BOT_DEPARTMENT_DRAG);
  const destination = (bot: Bot, event: DragEvent<HTMLElement>): DropTarget | null => {
    if (source.current === bot.id) return null;
    const { top, height } = event.currentTarget.getBoundingClientRect();
    const middle = height > 0 && Math.abs(event.clientY - top - height / 2) < height / 4;
    return !bot.section && middle ? { botId: bot.id } : { section: bot.section ?? "" };
  };
  const dropHandlers = (pick: (event: DragEvent<HTMLElement>) => DropTarget | null) => {
    const current = (event: DragEvent<HTMLElement>) => {
      const bot = bots.find(candidate => candidate.id === source.current);
      if (!bot || !canDrag(bot)) return null;
      const next = pick(event);
      return next && ("botId" in next || next.section !== (bot.section ?? "")) ? next : null;
    };
    return {
      onDragOver: (event: DragEvent<HTMLElement>) => {
        if (!accepts(event)) return;
        const next = current(event);
        event.stopPropagation();
        if (next) { event.preventDefault(); event.dataTransfer.dropEffect = "move"; }
        setTarget(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
      },
      onDrop: (event: DragEvent<HTMLElement>) => {
        if (!accepts(event)) return;
        event.stopPropagation();
        const next = current(event);
        const botId = source.current;
        end();
        if (!next || !botId) return;
        event.preventDefault();
        if ("section" in next) moveBotsToSection(dispatch, [botId], next.section);
        else startNew([next.botId, botId]);
      },
    };
  };
  // A shared handler keeps memoized bot rows stable. Look up the current section and permissions at drop time.
  const rowBot = (event: DragEvent<HTMLElement>) => {
    const bot = bots.find(candidate => candidate.id === event.currentTarget.dataset.departmentBot);
    return canDrag(bot) ? bot : undefined;
  };
  const handlers: BotDepartmentDrag = {
    ...dropHandlers(event => {
      const bot = rowBot(event);
      return bot ? destination(bot, event) : null;
    }),
    onDragStart: event => {
      const bot = rowBot(event);
      if (!bot) return;
      source.current = bot.id;
      setDragging(bot.id);
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData(BOT_DEPARTMENT_DRAG, bot.id);
    },
    onDragEnd: end,
  };
  const latest = useRef(handlers);
  useLayoutEffect(() => { latest.current = handlers; });
  const rowHandlers = useMemo<BotDepartmentDrag>(() => ({
    onDragStart: event => latest.current.onDragStart(event),
    onDragOver: event => latest.current.onDragOver(event),
    onDrop: event => latest.current.onDrop(event),
    onDragEnd: () => latest.current.onDragEnd(),
  }), []);
  return {
    pending: naming?.kind === "new" ? NEW_DEPARTMENT : null,
    preview: (visible: Bot[]) => naming?.kind === "new"
      ? visible.map(bot => naming.botIds.includes(bot.id) ? { ...bot, section: NEW_DEPARTMENT } : bot) : visible,
    startNew: (botId: string) => startNew([botId]),
    row: (bot: Bot) => canDrag(bot) ? rowHandlers : undefined,
    zone: (section: string | null, fallback: ReturnType<typeof dropHandlers>) => {
      const handlers = dropHandlers(() => section !== null && section !== NEW_DEPARTMENT ? { section } : null);
      return {
        onDragOver: (event: DragEvent<HTMLElement>) => (accepts(event) ? handlers : fallback).onDragOver(event),
        onDrop: (event: DragEvent<HTMLElement>) => (accepts(event) ? handlers : fallback).onDrop(event),
      };
    },
    rowTarget: (id: string) => Boolean(target && "botId" in target && target.botId === id),
    sectionTarget: (section: string | null) => Boolean(target && "section" in target && target.section === section),
    ungroupSlot: enabled && Boolean(bots.find(bot => bot.id === dragging)?.section),
    startRename: (section: string) => setNaming({ kind: "rename", section }),
    field: (name: string | null): SectionNaming | undefined => {
      if (!naming || name === null || name !== (naming.kind === "new" ? NEW_DEPARTMENT : naming.section)) return undefined;
      return {
        value: naming.kind === "new" ? naming.name : naming.section,
        label: naming.kind === "new" ? t("sidebar.section.newContextAria") : t("team.renameAria", { name }),
        onCommit: (draft) => {
          setNaming(null);
          if (naming.kind === "new") {
            const next = draft.trim() || naming.name;
            moveBotsToSection(dispatch, naming.botIds.filter(id => bots.some(bot => bot.id === id && !bot.hidden)), next);
            onNamed(next);
          } else {
            const next = nextRename(naming.section, draft);
            if (next) void renameDepartment(dispatch, naming.section, next)
              .then(() => onRenamed(naming.section, next), cause => onError(cause instanceof Error ? cause.message : String(cause)));
          }
        },
        onCancel: () => {
          setNaming(null);
          onCancelled(naming.kind === "rename" ? naming.section : undefined);
        },
      };
    },
  };
}
