import { BuiButton } from "@/beautiful";
import { Trash2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";

export function BotDeleteMenuItem({ deleting, onClick, className = "flex w-full items-center gap-3 px-3.5 py-2 text-left text-[14px]" }: { deleting: boolean; onClick: () => void; className?: string }) {
  return (
    <BuiButton icon={<Trash2 size={16} />} loading={Boolean(deleting)} variant="ghost"
      disabled={deleting}
      aria-busy={deleting || undefined}
      onClick={onClick}
      data-bui-hint={deleting ? t("sidebar.bot.deleteCheckingTitle") : undefined}
      className={cn("h-auto p-0 whitespace-normal",
        className,
        "text-bui-danger",
        deleting ? "cursor-default opacity-40" : "interaction:bg-bui-hover",
      )}
    >
      {deleting ? t("sidebar.bot.deleteChecking") : t("common.delete")}
    </BuiButton>
  );
}
