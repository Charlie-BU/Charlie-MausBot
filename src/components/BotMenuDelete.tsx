import { BuiButton } from "@/beautiful";
import { Trash2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";

export function BotDeleteMenuItem({ deleting, onClick, className }: { deleting: boolean; onClick: () => void; className?: string }) {
  return (
    <BuiButton
      icon={<Trash2 size={15} />}
      loading={Boolean(deleting)}
      variant="ghost"
      danger
      role="menuitem"
      data-glide-row={deleting ? undefined : ""}
      disabled={deleting}
      aria-busy={deleting || undefined}
      onClick={onClick}
      data-bui-hint={deleting ? t("sidebar.bot.deleteCheckingTitle") : undefined}
      className={cn("bui-menu-item bui-menu-item-danger", className)}
    >
      {deleting ? t("sidebar.bot.deleteChecking") : t("common.delete")}
    </BuiButton>
  );
}
