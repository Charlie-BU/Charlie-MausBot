import type { RefObject } from "react";
import { BookOpen, Sparkles, Target } from "lucide-react";
import { BuiButton } from "@/beautiful";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { ComposerSlashCommand } from "@/lib/composer-commands";
import type { MenuMotion } from "./MenuMotion";

/** The composer's / list: room commands like /goal, then the bot's skills. */
export function SlashCommandMenu({ listRef, motion, commands, highlight, onPick, onHighlight }: {
  listRef: RefObject<HTMLDivElement | null>;
  motion: MenuMotion;
  commands: ComposerSlashCommand[];
  highlight: number;
  onPick: (command: ComposerSlashCommand) => void;
  onHighlight: (index: number) => void;
}) {
  if (!motion.shown) return null;
  return (
    <div
      id="composer-slash-menu"
      ref={listRef}
      role="listbox"
      aria-label={t("composer.commands.aria")}
      className={cn("absolute bottom-full start-2 z-20 mb-2 max-h-80 w-80 max-w-[calc(100%-1rem)] overflow-x-hidden overflow-y-auto overscroll-contain rounded-[var(--radius-menu)] bg-bui-surface p-1 shadow-bui-overlay", motion.className)} {...motion.exitProps}
    >
      <div className="border-b border-bui-line px-2.5 py-1.5 text-[11px] font-medium tracking-wide text-bui-faint">
        {t("composer.commands.title")}
      </div>
      {commands.map((command, index) => (
        <BuiButton
          variant="ghost"
          id={`composer-slash-option-${index}`}
          key={`${command.kind}:${command.id}`}
          data-command-index={index}
          role="option"
          aria-selected={index === highlight}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onPick(command)}
          onMouseEnter={() => onHighlight(index)}
          className={cn(
            "flex h-auto w-full items-center justify-start gap-3 rounded-[8px] px-2.5 py-2 text-start font-normal whitespace-normal",
            index === highlight ? "bg-bui-hover" : "",
          )}
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-bui-brand-tint text-bui-brand-ink">
            {command.kind === "skill" ? (
              <Sparkles size={15} aria-hidden="true" />
            ) : command.id === "goal" ? (
              <Target size={15} aria-hidden="true" />
            ) : (
              <BookOpen size={15} aria-hidden="true" />
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate text-[13.5px] font-medium text-bui-brand-ink">{command.label}</span>
              {command.kind === "skill" && (
                <span className="shrink-0 rounded-full bg-bui-brand-tint px-1.5 text-[11px] font-medium leading-4 text-bui-brand-ink">{t("composer.command.skillTag")}</span>
              )}
            </span>
            <span className="block truncate text-xs text-bui-muted">
              {command.description}
            </span>
          </span>
        </BuiButton>
      ))}
    </div>
  );
}
