import { BuiProgress } from "@/beautiful";
import { t } from "@/lib/i18n";

export function FrameLoading() {
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex" data-frame-loading="">
      <BuiProgress label={t("app.loading")} />
    </div>
  );
}
