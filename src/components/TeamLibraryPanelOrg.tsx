import { BuiButton } from "@/beautiful";
import { Building2, Check, Loader2 } from "lucide-react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import {
  orgCardAction,
  orgCardNotes,
  orgContentsLine,
  orgModeBadge,
  orgPublisherLine,
  type OrgLibraryListing,
  type OrgLibraryPackage,
} from "@/lib/org-library";

const GLYPHS = [
  "bg-cyan-500/15 text-cyan-300",
  "bg-purple-500/15 text-purple-300",
  "bg-emerald-500/15 text-emerald-300",
  "bg-orange-500/15 text-orange-300",
] as const;

export function OrgLibraryTab({
  listing,
  busy,
  notice,
  error,
  onAdd,
  onDetails,
}: {
  listing: OrgLibraryListing & { organization: { id: string; name: string } };
  busy: string | null;
  notice: string;
  error: string;
  onAdd: (entry: OrgLibraryPackage) => void;
  onDetails: (entry: OrgLibraryPackage) => void;
}) {
  const name = listing.organization.name;
  return (
    <div>
      <p className="max-w-2xl text-[13px] leading-relaxed text-bui-muted">{t("orgLibrary.intro", { name })}</p>
      {listing.packages.length === 0 ? (
        <p className="mt-6 text-[13px] text-bui-muted">{t("orgLibrary.empty", { name })}</p>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-x-10 md:grid-cols-2">
          {listing.packages.map((entry, index) => (
            <OrgPackageCard key={entry.packageId} entry={entry} index={index} busy={busy} onAdd={onAdd} onDetails={onDetails} />
          ))}
        </div>
      )}
      {notice && <div role="status" className="mt-4 rounded-bui-control bg-bui-hover px-3 py-2 text-[13px] text-bui-muted">{notice}</div>}
      {error && <div role="alert" className="mt-4 rounded-bui-control bg-bui-red-tint px-3 py-2 text-[13px] text-bui-danger">{error}</div>}
    </div>
  );
}

function OrgPackageCard({
  entry,
  index,
  busy,
  onAdd,
  onDetails,
}: {
  entry: OrgLibraryPackage;
  index: number;
  busy: string | null;
  onAdd: (entry: OrgLibraryPackage) => void;
  onDetails: (entry: OrgLibraryPackage) => void;
}) {
  const action = orgCardAction(entry);
  const badge = orgModeBadge(entry);
  const notes = orgCardNotes(entry);
  const adding = busy === entry.packageId;
  return (
    <article className="flex min-h-[104px] items-center gap-3 border-b border-bui-soft px-1 py-4">
      <div className={cn("flex size-11 shrink-0 items-center justify-center rounded-bui-card", GLYPHS[index % GLYPHS.length])}>
        <Building2 size={20} />
      </div>
      <div className="min-w-0 flex-1">
        <h3 className="truncate text-[14px] font-medium text-bui-ink">{entry.name}</h3>
        <p className="mt-0.5 truncate text-[13px] text-bui-muted">{entry.tagline}</p>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-bui-muted">
          <span>{orgPublisherLine(entry)}</span>
          {badge && <span className="rounded-full bg-bui-tint px-2 py-0.5 text-bui-link">{badge}</span>}
          {entry.release && <span>{entry.release.version}</span>}
        </p>
        <p className="mt-0.5 truncate text-[12px] text-bui-muted">{orgContentsLine(entry.contents)}</p>
        {notes.map((note) => <p key={note} className="mt-0.5 text-[12px] text-bui-warning">{note}</p>)}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1.5">
        {action === "add" && (
          <BuiButton variant="primary"
            onClick={() => onAdd(entry)}
            disabled={busy !== null}
            aria-label={t("orgLibrary.addAria", { name: entry.name })}
            className="min-w-[72px]"
          >
            {adding && <Loader2 size={13} className="animate-spin" />}
            {adding ? t("orgLibrary.adding") : t("orgLibrary.add")}
          </BuiButton>
        )}
        {action === "added" && (
          <span className="flex items-center gap-1 rounded-full bg-bui-canvas px-3 py-1.5 text-[12px] text-bui-muted">
            <Check size={13} className="text-bui-success" />{t("orgLibrary.added")}
          </span>
        )}
        {action === "updateApp" && <span className="max-w-[140px] text-right text-[12px] text-bui-muted">{t("orgLibrary.updateApp")}</span>}
        {action === "notReady" && <span className="text-[12px] text-bui-muted">{t("orgLibrary.notReady")}</span>}
        {action === "noRelease" && <span className="text-[12px] text-bui-muted">{t("orgLibrary.noRelease")}</span>}
        {entry.blob === "ready" && (
          <BuiButton size="sm"
            onClick={() => onDetails(entry)}
            disabled={busy !== null}
            aria-label={t("orgLibrary.detailsAria", { name: entry.name })}
          >
            {t("orgLibrary.details")}
          </BuiButton>
        )}
      </div>
    </article>
  );
}
