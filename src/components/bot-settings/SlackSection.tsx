import { ExternalLink } from "lucide-react";

import { t } from "@/lib/i18n";

export function SlackSection({ managementUrl }: { managementUrl: string }) {
  return (
    <div className="flex flex-col gap-3 text-[13px] leading-relaxed text-bui-muted">
      <p>{t("botSlack.body")}</p>
      <a
        href={managementUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="flex w-fit items-center gap-2 rounded-bui-control bg-bui-canvas px-3 py-2 font-medium text-bui-ink interaction:bg-bui-hover"
      >
        {t("botSlack.manage")} <ExternalLink size={14} aria-hidden="true" />
      </a>
    </div>
  );
}
