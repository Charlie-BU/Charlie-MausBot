import { BuiButton, BuiDialogBody, BuiIconButton, BuiModal, BuiSearch } from "@/beautiful";
import { track } from "@/lib/analytics";
import { t } from "@/lib/i18n";
import { addTemplate } from "@/lib/template-add";
import { templateDetailsOf } from "@/lib/template-details";
import { orgCardAction, orgPackagePreview, type OrgLibraryListing, type OrgLibraryPackage } from "@/lib/org-library";
import type { PackageDocument } from "../../shared/package-format";
import { COMMUNITY_REPOSITORY_URL, type TemplateDetails } from "../../shared/share-card";
import type { Routine } from "@/lib/routines";
import { openExternalLink } from "@/lib/app-links";
import { api, useStore, type Bot, type Group } from "@/state/store";
import { ArrowLeft, Check, ExternalLink, Github, Loader2, Users } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { catalogCopy, catalogMatches, type TeamCatalog, type TeamCatalogEntry } from "@/lib/team-catalog";

import { ReadyBotGallery } from "./ReadyBotGallery";
import { OrgLibraryTab } from "./TeamLibraryPanelOrg";
import { TemplateDetailsBody } from "./TemplateCard";

export interface TeamImportResult {
  name: string;
  members: number;
  presets?: number;
  connections?: number;
}

/** What the preview is of: a community team (its file, added as a file) or a package from the organization's library. */
type Pending = { details: TemplateDetails; manifest: unknown; org?: undefined } | { details: TemplateDetails; manifest?: undefined; org: OrgLibraryPackage };

function TeamGlyph() {
  return (
    <div className="flex size-11 shrink-0 items-center justify-center rounded-bui-card bg-bui-canvas text-bui-muted">
      <Users size={20} />
    </div>
  );
}

/** Templates: one gallery of ready-made bots, the organization's library and the community teams. Import and Share
 * live elsewhere ("+" → Import…, a department's Share). */
export function TeamLibraryPanel({
  open = true,
  onClose,
  onImported,
  returnFocusRef,
}: {
  open?: boolean;
  onClose: () => void;
  onImported: (result: TeamImportResult) => void;
  returnFocusRef: React.RefObject<HTMLButtonElement | null>;
}) {
  const { dispatch } = useStore();
  const backRef = useRef<HTMLButtonElement>(null);
  const [catalog, setCatalog] = useState<TeamCatalog | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState("");
  const [busySlug, setBusySlug] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [importing, setImporting] = useState(false);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [nestedDialog, setNestedDialog] = useState(false);
  const [orgListing, setOrgListing] = useState<OrgLibraryListing | null>(null);
  const [orgBusy, setOrgBusy] = useState<string | null>(null);
  const [orgNotice, setOrgNotice] = useState("");
  const [orgError, setOrgError] = useState("");

  const loadCatalog = useCallback(async () => {
    setCatalogLoading(true);
    setCatalogError("");
    try {
      // SAFETY: this endpoint is owned by the app and returns TeamCatalog.
      setCatalog((await api("/api/team-library/catalog")) as TeamCatalog);
    } catch (cause) {
      setCatalogError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setCatalogLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) void loadCatalog();
  }, [open, loadCatalog]);

  const loadOrgLibrary = useCallback(async () => {
    try {
      // SAFETY: this endpoint is owned by the app and returns OrgLibraryListing.
      setOrgListing((await api("/api/org-library")) as OrgLibraryListing);
    } catch {
      setOrgListing({ organization: null, packages: [] });
    }
  }, []);

  useEffect(() => {
    if (open) void loadOrgLibrary();
  }, [open, loadOrgLibrary]);

  const back = () => {
    setPending(null);
    setError("");
  };
  useEffect(() => {
    if (open && pending) backRef.current?.focus({ preventScroll: true });
  }, [open, pending]);

  const loadLibraryTeam = async (entry: TeamCatalogEntry) => {
    setBusySlug(entry.slug);
    setError("");
    try {
      const manifest: unknown = await api(`/api/team-library/teams/${entry.slug}`);
      setPending({ details: templateDetailsOf(manifest), manifest });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusySlug(null);
    }
  };

  const importTeam = async (manifest: unknown, name: string) => {
    setImporting(true);
    setError("");
    try {
      const response = await addTemplate(manifest, dispatch);
      track("team_imported", { members: response.bots.length, source: "library", mode: "add", format: "package" });
      onImported({
        name,
        members: response.bots.length,
        ...(response.connections?.length ? { connections: response.connections.length } : {}),
        ...(response.presets?.length ? { presets: response.presets.length } : {}),
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setImporting(false);
    }
  };

  const loadOrgDetails = async (entry: OrgLibraryPackage) => {
    setOrgBusy(entry.packageId);
    setOrgError("");
    try {
      // SAFETY: this endpoint is owned by the app and returns the verified release.
      const preview = (await api(`/api/org-library/packages/${entry.packageId}`)) as { document: PackageDocument };
      setPending({ details: orgPackagePreview(preview.document), org: entry });
      setError("");
    } catch (cause) {
      setOrgError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setOrgBusy(null);
    }
  };

  const addOrgPackage = async (entry: OrgLibraryPackage) => {
    setOrgBusy(entry.packageId);
    setImporting(true);
    setOrgError("");
    setOrgNotice("");
    setError("");
    try {
      // SAFETY: this endpoint is owned by the app and returns the added records.
      const response = (await api("/api/org-library/add", {
        method: "POST",
        body: JSON.stringify({ packageId: entry.packageId }),
      })) as { alreadyAdded: boolean; bots?: Bot[]; groups?: Group[]; routines?: Routine[]; connections?: unknown[] };
      for (const bot of response.bots ?? []) dispatch({ type: "botAdded", bot });
      for (const group of response.groups ?? []) dispatch({ type: "groupPatched", group });
      for (const routine of response.routines ?? []) dispatch({ type: "routinePatched", routine });
      const first = response.bots?.find((bot) => !bot.hidden);
      track("team_imported", { members: response.bots?.length ?? 0, source: "organization", mode: "add", format: "package" });
      if (first) {
        dispatch({ type: "select", id: first.id });
        onImported({
          name: entry.name,
          members: response.bots!.length,
          ...(response.connections?.length ? { connections: response.connections.length } : {}),
        });
        return;
      }
      setPending(null);
      if (!response.alreadyAdded) setOrgNotice(t("orgLibrary.addedSkills", { name: entry.name }));
      await loadOrgLibrary();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      if (pending?.org) setError(message);
      else setOrgError(message);
      await loadOrgLibrary();
    } finally {
      setOrgBusy(null);
      setImporting(false);
    }
  };

  const normalizedSearch = search.trim().toLowerCase();
  const visibleTeams = (catalog?.teams ?? []).filter((entry) => !normalizedSearch || catalogMatches(entry, normalizedSearch));

  return (
    <BuiModal open={open} onClose={onClose} escToExit={!nestedDialog} maskClosable={!nestedDialog}
      onEscape={pending ? back : onClose} returnFocusRef={returnFocusRef} busy={importing}
      blur={false} layout="directory" backdropLayer="z-50" composed
      className="bui-templates" width="min(1000px, 100%)" closeLabel={t("templates.close")}
      title={<span className="flex min-w-0 items-center gap-2">
        {pending && <BuiIconButton ref={backRef} variant="ghost" label={t("templates.back")} onClick={back}
          disabled={importing} icon={<ArrowLeft size={17} className="rtl:-scale-x-100" />} />}
        <span className="min-w-0 truncate">{pending ? pending.details.name : t("templates.title")}</span>
      </span>}
      toolbar={pending ? undefined : <>
        <p className="mb-3 text-[13px] text-bui-muted">{t("templates.subtitle")}</p>
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1"><BuiSearch label={t("templates.search")} value={search} onChange={setSearch} /></div>
          <BuiButton size="sm" aria-label={t("templates.openRepository")} title={t("templates.openRepository")}
            onClick={() => void openExternalLink(catalog?.repositoryUrl || COMMUNITY_REPOSITORY_URL).catch(() => {})}>
            <Github size={15} />
            <span className="max-sm:hidden">{t("templates.communityRepo")}</span>
            <ExternalLink size={12} />
          </BuiButton>
        </div>
      </>}
      footer={!pending ? undefined : <>
        {pending.org ? (
          orgCardAction(pending.org) === "add" ? (
            <BuiButton variant="primary" onClick={() => void addOrgPackage(pending.org!)} loading={importing} aria-label={t("orgLibrary.addAria", { name: pending.org.name })}>

              {importing ? t("orgLibrary.adding") : t("orgLibrary.add")}
            </BuiButton>
          ) : (
            <span className="flex shrink-0 items-center gap-1 rounded-full bg-bui-canvas px-4 py-2 text-[13px] text-bui-muted">
              <Check size={14} className="text-bui-success" />{t("orgLibrary.added")}
            </span>
          )
        ) : (
          <BuiButton variant="primary" onClick={() => void importTeam(pending.manifest, pending.details.name)} loading={importing}>

            {importing ? t("templates.importing") : t("templates.addTeam")}
          </BuiButton>
        )}
      </>}>
      <BuiDialogBody resetKey={pending ? "details" : search} busy={importing}>
        {pending ? (
          <div className="mx-auto max-w-2xl">
            <TemplateDetailsBody details={pending.details} />
            {error && <p role="alert" className="mt-4 text-[13px] text-bui-danger">{error}</p>}
          </div>
        ) : (
          <div data-template-gallery="">
            {orgListing?.organization && (
              <section className="mb-8" aria-label={t("orgLibrary.tab", { name: orgListing.organization.name })}>
                <div className="mb-2 text-[12px] font-medium text-bui-muted">{t("orgLibrary.tab", { name: orgListing.organization.name })}</div>
                <OrgLibraryTab
                  listing={orgListing as OrgLibraryListing & { organization: { id: string; name: string } }}
                  busy={orgBusy}
                  notice={orgNotice}
                  error={orgError}
                  onAdd={(entry) => void addOrgPackage(entry)}
                  onDetails={(entry) => void loadOrgDetails(entry)}
                />
              </section>
            )}
            <ReadyBotGallery search={search} onDialog={setNestedDialog} onAdded={onClose} />
            <div className="mb-3 text-[12px] font-medium text-bui-muted">
              {search ? t("templates.searchResults") : t("templates.communityTemplates")}
            </div>
            {error && <div role="alert" className="mb-3 rounded-bui-control bg-bui-red-tint px-3 py-2 text-[13px] text-bui-danger">{error}</div>}
            {catalogLoading && (
              <div className="flex items-center justify-center gap-2 py-24 text-[13px] text-bui-muted">
                <Loader2 size={16} className="animate-spin" /> {t("templates.loading")}
              </div>
            )}
            {!catalogLoading && catalogError && (
              <div className="rounded-bui-card bg-bui-red-tint p-4 text-[13px] text-bui-danger">
                <p>{catalogError}</p>
                <BuiButton size="sm" onClick={() => void loadCatalog()} className="mt-3">{t("common.tryAgain")}</BuiButton>
              </div>
            )}
            {!catalogLoading && catalog && (
              <div className="grid grid-cols-1 gap-x-10 md:grid-cols-2">
                {visibleTeams.map((entry) => {
                  const copy = catalogCopy(entry);
                  return (
                    <article key={entry.slug} className="flex min-h-[104px] items-center gap-3 border-b border-bui-soft px-1 py-4">
                      <TeamGlyph />
                      <div className="min-w-0 flex-1">
                        <h3 className="truncate text-[13px] font-medium text-bui-ink">{copy.name}</h3>
                        <p className="mt-0.5 truncate text-[13px] text-bui-muted">{copy.outcome ?? copy.summary}</p>
                        <p className="mt-1 truncate text-[12px] text-bui-muted">
                          {t("templates.botCount", { count: entry.members })} · {t("templates.playbookCount", { count: entry.skills.length })}
                          {entry.requires.apps.length > 0 && ` · ${entry.requires.apps.join(", ")}`}
                          {entry.setupMinutes && ` · ${t("templates.minutes", { count: entry.setupMinutes })}`}
                        </p>
                      </div>
                      <BuiButton size="sm"
                        onClick={() => void loadLibraryTeam(entry)}
                        disabled={busySlug !== null}
                        className="min-w-[72px] shrink-0"
                      >
                        {busySlug === entry.slug && <Loader2 size={13} className="animate-spin" />}
                        {busySlug === entry.slug ? t("templates.loadingShort") : t("templates.load")}
                      </BuiButton>
                    </article>
                  );
                })}
              </div>
            )}
            {!catalogLoading && catalog && visibleTeams.length === 0 && (
              <div className="flex min-h-56 flex-col items-center justify-center text-center">
                <div className="text-[13px] font-medium text-bui-ink">{t("templates.noneFound")}</div>
                <div className="mt-1 text-[13px] text-bui-muted">{t("templates.tryDifferentSearch")}</div>
              </div>
            )}
          </div>
        )}
      </BuiDialogBody>
    </BuiModal>
  );
}
