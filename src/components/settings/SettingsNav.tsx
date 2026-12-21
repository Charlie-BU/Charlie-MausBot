import { useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { Laptop } from "lucide-react";
import {
  BuiButton,
  BuiEmpty,
  BuiInput,
  GlideMenu,
  IconChevronRight,
  IconExternalLink,
  IconSearch,
} from "@/beautiful";
import { HELP_CENTER_URL, desktopAppVersion } from "@/lib/app-links";
import { productName } from "@/lib/brand";
import { cloudColor } from "@/lib/cloud-look";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { isMacPlatform } from "@/lib/keyboard-shortcuts";
import { placeInitials } from "@/lib/places";
import { useUpdaterState } from "@/lib/updater";
import { useStore } from "@/state/store";
import { keySection, type KeyEntry } from "../keys/key-catalog";
import { PlaceMark } from "../PlacesRail";
import { StatusDot } from "../SettingsPrimitives";
import { usePhonePlaceState } from "./phone-status";
import type { SettingsPlace } from "./settings-context";
import {
  OWNERS,
  pageById,
  type SearchHit,
  type SettingsContext,
  type SettingsOwner,
  type SettingsPage,
  type SettingsPageId,
} from "./settings-index";

export function PlaceBadge({
  place,
  size,
}: {
  place: Pick<SettingsPlace, "kind" | "name" | "color"> & { named?: boolean };
  size: number;
}) {
  if (cloudColor(place.color)) {
    return (
      <PlaceMark
        place={{
          kind: place.kind === "server" ? "cloud" : place.kind,
          name: place.name,
          color: place.color,
          ...(place.named ? { named: true as const } : {}),
        }}
        size={size}
      />
    );
  }
  const glyph = size <= 14 ? 10 : size <= 20 ? 12 : 14;
  return (
    <span
      aria-hidden="true"
      data-place-badge={place.kind}
      style={{
        display: "grid",
        placeItems: "center",
        flexShrink: 0,
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.3),
        fontSize: Math.max(7, Math.round(size * 0.4)),
        fontWeight: 600,
        lineHeight: 1,
        background: "var(--b-inset)",
        color: "var(--b-ink-2)",
        boxShadow: "var(--b-shadow-hairline)",
      }}
    >
      {place.kind === "computer" && !place.named ? <Laptop size={glyph} strokeWidth={1.75} /> : placeInitials(place.name)}
    </span>
  );
}

export function AppIcon({ size }: { size: number }) {
  return (
    <span
      style={{
        position: "relative",
        display: "inline-flex",
        flexShrink: 0,
        width: size,
        height: size,
        borderRadius: 6,
        overflow: "hidden",
        boxShadow: "var(--b-shadow-hairline)",
      }}
    >
      <img src="/app-icon.svg" alt="" width={size} height={size} style={{ width: size, height: size }} />
    </span>
  );
}

export function usePlaceSubLine(place: SettingsPlace): string {
  const { state } = useStore();
  const update = useUpdaterState();
  if (update?.status === "downloaded" && place.kind === "computer") return t("sidebar.update.readyShort");
  if (place.kind === "computer") {
    const count = state.bots.length;
    return count === 0
      ? t("settings.place.botsNone")
      : count === 1
        ? t("settings.place.botsOne")
        : t("settings.place.botsMany", { count });
  }
  return place.kind === "server" ? t("settings.place.running") : t("settings.place.alwaysOn");
}

export function useAppSubLine(desktop: boolean): string {
  const update = useUpdaterState();
  if (!desktop) return t("settings.scope.browser");
  const version = desktopAppVersion();
  if (update?.status === "downloaded") return t("settings.app.updateReadyLine", { version });
  if (update?.status === "available") return t("settings.app.updateAvailableLine", { version });
  if (update?.status === "downloading") {
    return update.percent == null
      ? t("settings.app.downloadingStartLine", { version })
      : t("settings.app.downloadingLine", { version, percent: Math.round(update.percent) });
  }
  if (update?.status === "preparing") return t("settings.app.downloadingStartLine", { version });
  if (update?.status === "checking") return t("settings.app.checkingLine", { version });
  return t("settings.app.upToDateLine", { version });
}

export function ownerLabel(owner: SettingsOwner, place: SettingsPlace, desktop: boolean): string {
  if (owner === "place") return place.name;
  return desktop ? t("settings.page.app") : t("settings.page.browser");
}

export function pageLabel(page: SettingsPage, place: SettingsPlace, _desktop: boolean): string {
  if (page.id === "overview") return place.name;
  return t(page.labelKey);
}

export interface NavProps {
  ctx: SettingsContext;
  place: SettingsPlace;
  pages: SettingsPage[];
  current: SettingsPageId | null;
  query: string;
  hits: SearchHit[];
  onQuery: (query: string) => void;
  onOpen: (page: SettingsPageId) => void;
  onHit: (hit: SearchHit) => void;
  keyHits: KeyEntry[];
  onKey: (entry: KeyEntry) => void;
  onClose: () => void;
  narrow: boolean;
}

export function SettingsSearchField({
  query,
  onQuery,
  onClose,
  onFirst,
}: {
  query: string;
  onQuery: (query: string) => void;
  onClose: () => void;
  onFirst: () => void;
}) {
  return (
    <BuiInput
      type="search"
      value={query}
      onChange={onQuery}
      allowClear
      clearLabel={t("settings.search.clear")}
      placeholder={t("settings.searchAria")}
      aria-label={t("settings.searchAria")}
      prefix={<IconSearch size={14} />}
      suffix={!query ? <kbd aria-hidden="true" className="bui-kbd">/</kbd> : undefined}
      dataAttributes={{ "data-settings-search": "" }}
      onKeyDown={(event) => {
        if (event.key === "ArrowDown") {
          event.preventDefault();
          onFirst();
          return;
        }
        if (event.key !== "Escape") return;
        event.stopPropagation();
        if (query) onQuery("");
        else onClose();
      }}
    />
  );
}

function moveFocus(event: ReactKeyboardEvent<HTMLElement>) {
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
  const items = [
    ...event.currentTarget.querySelectorAll<HTMLElement>(
      "button[data-settings-page], button[data-settings-hit], button[data-settings-key-result]",
    ),
  ];
  const at = items.indexOf(document.activeElement as HTMLElement);
  if (at < 0 && event.key !== "Home" && event.key !== "End") return;
  event.preventDefault();
  const next =
    event.key === "Home"
      ? 0
      : event.key === "End"
        ? items.length - 1
        : event.key === "ArrowDown"
          ? Math.min(items.length - 1, at + 1)
          : Math.max(0, at - 1);
  items[next]?.focus();
}

export function SettingsNav({
  ctx,
  place,
  pages,
  current,
  query,
  hits,
  keyHits,
  onKey,
  onQuery,
  onOpen,
  onHit,
  onClose,
  narrow,
}: NavProps) {
  const placeLine = usePlaceSubLine(place);
  const appLine = useAppSubLine(ctx.desktop);
  const phone = usePhonePlaceState(!ctx.client);
  const listRef = useRef<HTMLDivElement>(null);

  const groupMeta: Record<
    SettingsOwner,
    { groupLabel: string; badge: ReactNode; name: string; line: string }
  > = {
    place: {
      groupLabel: t("settings.bui.group.place"),
      badge: <PlaceBadge place={place} size={24} />,
      name: place.name,
      line: placeLine,
    },
    app: {
      groupLabel: t("settings.bui.group.device"),
      badge: <AppIcon size={24} />,
      name: ctx.desktop ? t("settings.page.app") : t("settings.page.browser"),
      line: appLine,
    },
  };

  const dot = (page: SettingsPageId): "success" | "warning" | null =>
    page === "phone" && phone.kind === "paired" && phone.connected
      ? "success"
      : page === "phone" && phone.kind === "attention"
        ? "warning"
        : null;

  const searching = query.trim() !== "";

  return (
    <nav
      aria-label={t("settings.title")}
      className={cn("bui-settings-sidebar", narrow && "is-narrow")}
    >
      <div className="bui-settings-search-box">
        <SettingsSearchField
          query={query}
          onQuery={onQuery}
          onClose={onClose}
          onFirst={() =>
            listRef.current
              ?.querySelector<HTMLElement>(
                "button[data-settings-hit], button[data-settings-key-result], button[data-settings-page]",
              )
              ?.focus()
          }
        />
      </div>
      <div ref={listRef} onKeyDown={moveFocus} className="bui-settings-nav-scroll bui-scroll">
        <div key={searching ? "results" : "nav"} className="bui-fade-swap">
          {searching ? (
            <SearchResults
              ctx={ctx}
              place={place}
              hits={hits}
              keyHits={keyHits}
              onKey={onKey}
              query={query}
              onHit={onHit}
            />
          ) : (
            <GlideMenu>
            {OWNERS.map((owner, index) => {
              const groupPages = pages.filter((page) => page.owner === owner);
              if (groupPages.length === 0) return null;
              const meta = groupMeta[owner];
              return (
                <div key={owner} role="group" aria-label={meta.name} data-settings-group={owner}>
                  {index > 0 && <hr className="bui-settings-group-divider" />}
                  <div className="bui-settings-group-head">
                    <span>{meta.groupLabel}</span>
                  </div>
                  <div className="bui-settings-identity" data-settings-identity={owner}>
                    {meta.badge}
                    <span className="bui-settings-identity-copy">
                      <span className="bui-settings-identity-name">{meta.name}</span>
                      <span className="bui-settings-identity-sub">{meta.line}</span>
                    </span>
                  </div>
                  <div className="bui-settings-nav-list">
                    {groupPages.map((page) => {
                      const Icon = page.icon;
                      const label = t(page.labelKey);
                      const statusTone = dot(page.id);
                      const isCurrent = current === page.id;
                      return (
                        <BuiButton
                          key={page.id}
                          variant="ghost"
                          data-glide-row=""
                          data-settings-page={page.id}
                          data-settings-section={page.id}
                          aria-current={isCurrent ? "page" : undefined}
                          onClick={() => onOpen(page.id)}
                          className="bui-settings-nav-item"
                          style={narrow ? { minHeight: 42, fontSize: 13.5 } : undefined}
                        >
                          <span className="bui-settings-nav-icon">
                            <Icon size={15} strokeWidth={1.75} aria-hidden="true" />
                          </span>
                          <span className="bui-settings-nav-label" title={label}>
                            {label}
                          </span>
                          {statusTone && <StatusDot tone={statusTone} />}
                          {narrow && <IconChevronRight size={14} className="bui-setting-chevron rtl:-scale-x-100" />}
                        </BuiButton>
                      );
                    })}
                  </div>
                </div>
              );
            })}
            </GlideMenu>
          )}
        </div>
      </div>
    </nav>
  );
}

function SearchResults({
  ctx,
  place,
  hits,
  keyHits,
  onKey,
  query,
  onHit,
}: {
  ctx: SettingsContext;
  place: SettingsPlace;
  hits: SearchHit[];
  keyHits: KeyEntry[];
  onKey: (entry: KeyEntry) => void;
  query: string;
  onHit: (hit: SearchHit) => void;
}) {
  const here = hits.filter((hit) => !hit.elsewhere).slice(0, 8);
  const elsewhere = hits.filter((hit) => hit.elsewhere).slice(0, 8);
  if (here.length === 0 && elsewhere.length === 0 && keyHits.length === 0) {
    return (
      <div data-settings-no-match="" className="flex flex-col items-center gap-2 py-4 text-center">
        <BuiEmpty description={t("settings.noMatch", { query: query.trim() })} />
        <a href={HELP_CENTER_URL} target="_blank" rel="noreferrer" className="bui-setting-link" style={{ fontSize: 12 }}>
          {t("settings.search.helpCenter")}
        </a>
      </div>
    );
  }
  return (
    <div className="bui-settings-nav-list" data-settings-results="">
      {here.map((hit) => (
        <HitRow key={`h:${hit.entry.id}`} ctx={ctx} place={place} hit={hit} query={query} onHit={onHit} />
      ))}
      {keyHits.map((entry) => (
        <BuiButton
          key={`k:${entry.id}`}
          variant="ghost"
          data-settings-key-result={entry.id}
          onClick={() => onKey(entry)}
          className="bui-settings-hit-item"
        >
          <span className="bui-settings-hit-title">{highlight(t(entry.labelKey), query)}</span>
          <span className="bui-settings-hit-sub">
            {[place.name, t("settings.bui.page.ai"), t(keySection(entry).titleKey)].join(" › ")}
          </span>
        </BuiButton>
      ))}
      {elsewhere.length > 0 && (
        <>
          <div className="bui-settings-group-head" style={{ paddingTop: 12 }}>
            {t("settings.search.otherPlaces")}
          </div>
          {elsewhere.map((hit) => (
            <HitRow key={`e:${hit.entry.id}`} ctx={ctx} place={place} hit={hit} query={query} onHit={onHit} />
          ))}
        </>
      )}
    </div>
  );
}

function highlight(label: string, query: string): ReactNode {
  const at = label.toLocaleLowerCase().indexOf(query.trim().toLocaleLowerCase());
  if (at < 0 || !query.trim()) return label;
  const end = at + query.trim().length;
  return (
    <>
      {label.slice(0, at)}
      <strong style={{ fontWeight: 600 }}>{label.slice(at, end)}</strong>
      {label.slice(end)}
    </>
  );
}

export function hitLabel(hit: SearchHit, place: SettingsPlace, desktop: boolean): string {
  if (hit.entry.id === "page:overview") return place.name;
  if (hit.entry.id === "page:app") return desktop ? t("settings.bui.page.updates") : t("settings.page.browser");
  return t(hit.entry.macLabelKey && isMacPlatform() ? hit.entry.macLabelKey : hit.entry.labelKey, {
    app: productName(),
    helper: "",
  });
}

function HitRow({
  ctx,
  place,
  hit,
  query,
  onHit,
}: {
  ctx: SettingsContext;
  place: SettingsPlace;
  hit: SearchHit;
  query: string;
  onHit: (hit: SearchHit) => void;
}) {
  const entry = hit.entry;
  const label = hitLabel(hit, place, ctx.desktop);
  const where = searchWhere(hit, place, ctx);
  const full = searchLocation(hit, place, ctx);
  const Icon = entry.jump ? null : pageById(entry.page).icon;
  return (
    <BuiButton
      variant="ghost"
      data-settings-hit={entry.id}
      onClick={() => onHit(hit)}
      title={full ? `${label} · ${full}` : label}
      className="bui-settings-hit-item"
    >
      <span className="flex w-full items-start gap-2">
        <span className="bui-settings-nav-icon" style={{ marginTop: 1 }}>
          {Icon && <Icon size={15} strokeWidth={1.75} aria-hidden="true" />}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span data-settings-hit-title="" className="bui-settings-hit-title" style={{ whiteSpace: "normal" }}>
            {highlight(label, query)}
          </span>
          {where && (
            <span data-settings-hit-location="" className="bui-settings-hit-sub">
              <span>{where.owner}</span>
              {where.page && <span>{` › ${where.page}`}</span>}
            </span>
          )}
        </span>
        {entry.jump && <IconExternalLink size={12} className="bui-setting-chevron" />}
      </span>
    </BuiButton>
  );
}

const PAGE_OWNER: Record<SettingsPageId, SettingsOwner> = {
  overview: "place",
  bots: "place",
  skills: "place",
  ai: "place",
  desktops: "place",
  vault: "place",
  usage: "place",
  data: "place",
  people: "place",
  general: "app",
  appearance: "app",
  phone: "app",
  "computer-use": "app",
  app: "app",
};

export function searchWhere(
  hit: SearchHit,
  place: SettingsPlace,
  ctx: SettingsContext,
): { owner: string; page?: string } | null {
  const entry = hit.entry;
  if (entry.jump) return { owner: searchLocation(hit, place, ctx) };
  if (entry.id === "page:overview") return null;
  const owner = PAGE_OWNER[entry.page];
  const ownerName = hit.elsewhere ? t("rail.thisComputer") : owner === "place" ? place.name : ownerLabel(owner, place, ctx.desktop);
  const page = pageById(entry.page);
  return {
    owner: ownerName,
    ...(!entry.id.startsWith("page:") ? { page: t(page.labelKey) } : {}),
  };
}

export function searchLocation(hit: SearchHit, place: SettingsPlace, ctx: SettingsContext): string {
  const entry = hit.entry;
  if (entry.jump === "apps") return t("settings.search.opensApps");
  if (entry.jump === "bot") return t("settings.search.onEachBot");
  if (entry.jump === "automations") return t("settings.search.opensAutomations");
  if (entry.jump === "shortcuts") return t("settings.search.opensShortcuts");
  if (entry.id === "page:overview") return "";
  const owner = PAGE_OWNER[entry.page];
  const ownerName = hit.elsewhere ? t("rail.thisComputer") : owner === "place" ? place.name : ownerLabel(owner, place, ctx.desktop);
  const page = pageById(entry.page);
  const parts: string[] = [ownerName];
  if (!entry.id.startsWith("page:")) parts.push(t(page.labelKey));
  const label = hitLabel(hit, place, ctx.desktop);
  if (entry.sectionKey && t(entry.sectionKey) !== label) parts.push(t(entry.sectionKey));
  return parts.join(" › ");
}
