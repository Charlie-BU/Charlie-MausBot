import type { RefObject } from "react";
import { BookOpen, Sparkles, Target } from "lucide-react";
import { BuiBadge, BuiButton } from "@/beautiful";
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
      className={cn("bui-scroll absolute bottom-full start-2 z-20 mb-2 max-h-80 w-80 max-w-[calc(100%-1rem)] overflow-x-hidden overflow-y-auto overscroll-contain rounded-bui-card bg-bui-elevated p-1 shadow-bui-overlay", motion.className)} {...motion.exitProps}
    >
      <div className="bui-menu-heading border-b border-bui-line-soft pb-1.5 mb-1">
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
            "bui-menu-item gap-2.5 px-2 py-2",
            index === highlight && "bg-bui-hover",
          )}
        >
          <span className="flex size-7 shrink-0 items-center justify-center rounded-bui-control bg-bui-inset text-bui-muted shadow-bui-hairline">
            {command.kind === "skill" ? (
              <Sparkles size={14} aria-hidden="true" />
            ) : command.id === "goal" ? (
              <Target size={14} aria-hidden="true" />
            ) : (
              <BookOpen size={14} aria-hidden="true" />
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate text-[13px] font-medium text-bui-ink">{command.label}</span>
              {command.kind === "skill" && (
                <BuiBadge tone="neutral" className="shrink-0">{t("composer.command.skillTag")}</BuiBadge>
              )}
            </span>
            <span className="bui-action-detail block truncate">
              {command.description}
            </span>
          </span>
        </BuiButton>
      ))}
    </div>
  );
}
