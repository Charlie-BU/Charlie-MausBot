import { useEffect, useMemo, useRef, useState } from "react";
import {
  BuiAlert,
  BuiButton,
  BuiProvider,
  IconChevronLeft,
  IconClose,
  useAppBuiTheme,
} from "@/beautiful";
import { cn } from "@/lib/cn";
import { GLASS_POPUP_GUTTER, glassPopupFrameStyle, glassPopupTopInset } from "@/lib/glass-popup";
import { t } from "@/lib/i18n";
import { keyboardFocusTarget } from "@/lib/keyboard-focus-target";
import { useMediaQuery } from "@/lib/use-media-query";
import { api, useStore, type ConfigStatus } from "@/state/store";
import { KEY_CATALOG, keyHidden, keyMatches, type KeyEntry } from "../keys/key-catalog";
import { openKeySettings } from "../keys/key-focus";
import { useIsTopLayer } from "../Layer";
import { SettingsLook } from "../SettingsPrimitives";
import { shortcutLabel } from "../ShortcutHint";
import { useSwitchToComputer } from "./inert";
import { SettingsPageBody } from "./pages/SettingsPageBody";
import { useSettingsContext, useSettingsPlace } from "./settings-context";
import {
  pageById,
  resolveSettingsTarget,
  searchSettings,
  visiblePages,
  type SearchHit,
  type SettingsPageId,
} from "./settings-index";
import { openSettingsSearchHit } from "./settings-search-navigation";
import { revealAnchor, SettingsShellContext, type SettingsShell } from "./settings-shell";
export { revealAnchor };
import { hitLabel, pageLabel, SettingsNav } from "./SettingsNav";
import { SettingsPageHeader } from "./SettingsPageHeader";
import { SettingsSkeletonCard, SettingsUnreachable } from "./SettingsStates";

const NARROW = "(max-width: 767.98px)";
const FOCUSABLE =
  'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
const OPENED = "omb-settings-opened";

function markOpened(): void {
  try {
    if (!localStorage.getItem(OPENED)) localStorage.setItem(OPENED, String(Date.now()));
  } catch {}
}

export function SettingsWindow() {
  const isTop = useIsTopLayer();
  const buiTheme = useAppBuiTheme();
  const { state, dispatch } = useStore();
  const ctx = useSettingsContext();
  const place = useSettingsPlace();
  const narrow = useMediaQuery(NARROW, false);
  const target = resolveSettingsTarget(state.appSettingsSection, ctx, state.appSettingsAnchor);
  const [anchor, setAnchor] = useState<string | null>(target.anchor ?? null);
  const [narrowPage, setNarrowPage] = useState(state.appSettingsSection !== "overview");
  const [narrowDir, setNarrowDir] = useState<"forward" | "back" | null>(null);
  const [query, setQuery] = useState("");
  const pages = visiblePages(ctx);
  const page = pageById(target.page);
  const providerRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setAnchor(target.anchor ?? null);
    setNarrowPage((open) => open || state.appSettingsSection !== "overview");
  }, [state.appSettingsSection, target.anchor]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      if (anchor) revealAnchor(scrollRef.current, anchor);
      else if (scrollRef.current) scrollRef.current.scrollTop = 0;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [anchor, target.page]);

  useEffect(() => window.ogb?.onOpenAppSettings?.(() => setQuery("")), []);
  useEffect(markOpened, []);

  const hits = useMemo(
    () =>
      searchSettings(
        query,
        ctx,
        (entry) => hitLabel({ entry, elsewhere: false, score: 0 }, place, ctx.desktop),
        (candidate) => pageLabel(candidate, place, ctx.desktop),
      ),
    [query, ctx, place],
  );

  const keyHits = useMemo(
    () =>
      ctx.client || !query.trim()
        ? []
        : KEY_CATALOG.filter(
            (entry) =>
              entry.id !== "box" &&
              !keyHidden(entry.id, state.config) &&
              keyMatches(entry, query.trim().toLowerCase(), state.config),
          ).slice(0, 8),
    [ctx.client, query, state.config],
  );

  const openKey = (entry: KeyEntry) => {
    setQuery("");
    setNarrowDir("forward");
    setNarrowPage(true);
    dispatch(entry.uses ? openKeySettings(entry.uses, entry.id) : openKeySettings(entry.id));
  };
  const computer = useSwitchToComputer();
  const close = () => dispatch({ type: "toggleAppSettings", open: false });
  const go = (next: SettingsPageId, nextAnchor?: string) => {
    setNarrowDir("forward");
    setNarrowPage(true);
    if (next === target.page) setAnchor(nextAnchor ?? null);
    dispatch({ type: "toggleAppSettings", open: true, section: next });
    if (nextAnchor) window.setTimeout(() => setAnchor(nextAnchor), 0);
  };
  const openHit = (hit: SearchHit) => {
    if (hit.elsewhere) {
      computer.open?.();
      return;
    }
    setQuery("");
    setNarrowDir("forward");
    setNarrowPage(true);
    setAnchor(hit.entry.anchor ?? null);
    openSettingsSearchHit(hit, dispatch);
  };

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || dialog.closest("[inert]")) return;
    const previousFocus = keyboardFocusTarget();
    dialog.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (!isTop() || dialog.closest("[inert]") || event.isComposing) return;
      const scope = providerRef.current ?? dialog;
      if (
        event.defaultPrevented ||
        [...scope.querySelectorAll<HTMLElement>('[role="dialog"], [role="alertdialog"]')].some(
          (child) => child !== dialog && child.getClientRects().length,
        )
      ) {
        return;
      }
      const field = dialog.querySelector<HTMLInputElement>("[data-settings-search]");
      const typing =
        document.activeElement instanceof HTMLInputElement ||
        document.activeElement instanceof HTMLTextAreaElement ||
        (document.activeElement as HTMLElement | null)?.isContentEditable;
      if (
        field &&
        ((event.key === "/" && !typing) || (event.key.toLowerCase() === "f" && (event.metaKey || event.ctrlKey)))
      ) {
        event.preventDefault();
        if (event.key === "/") {
          const swallowSlash = (inputEvent: Event) => inputEvent.preventDefault();
          field.addEventListener("beforeinput", swallowSlash, { once: true });
          window.setTimeout(() => field.removeEventListener("beforeinput", swallowSlash), 0);
        }
        field.focus();
        field.select();
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== "Tab") return;
      if (
        document.activeElement instanceof HTMLElement &&
        scope.contains(document.activeElement) &&
        !dialog.contains(document.activeElement)
      ) {
        return;
      }
      const focusable = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((element) =>
        element.checkVisibility(),
      );
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      if (
        event.shiftKey &&
        (document.activeElement === dialog ||
          document.activeElement === first ||
          !scope.contains(document.activeElement))
      ) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      previousFocus?.focus();
    };
  }, [dispatch, isTop]);

  const shell: SettingsShell = { ctx, place, page: target.page, anchor, go };
  const missing = target.missing ? pageLabel(pageById(target.missing), place, ctx.desktop) : undefined;
  const showList = narrow && !narrowPage;
  const compactBack =
    narrow &&
    typeof window !== "undefined" &&
    window.innerWidth / 2 - 16 - (30 + t("settings.title").length * 7) <
      (pageLabel(page, place, ctx.desktop).length * 9) / 2;

  const isWidePage = target.page === "usage" || target.page === "people" || target.page === "data";

  return (
    <SettingsLook.Provider value={true}>
      <SettingsShellContext.Provider value={shell}>
        <BuiProvider containerRef={providerRef} theme={buiTheme} withToast data-settings-look="bui">
          <div
            className="bui-settings-frame"
            data-solid-popup
            data-settings-sheet
            data-settings-look="bui"
            style={{
              ...glassPopupFrameStyle(),
              ["--settings-narrow-top" as string]: `${glassPopupTopInset() === GLASS_POPUP_GUTTER ? 12 : glassPopupTopInset()}px`,
            }}
            onMouseDown={(event) => event.target === event.currentTarget && close()}
          >
            <div
              ref={dialogRef}
              role="dialog"
              data-look="settings"
              data-settings-window=""
              aria-modal="true"
              aria-labelledby="app-settings-title"
              tabIndex={-1}
              style={{ outline: "none" }}
              data-settings-page-open={target.page}
              className="bui-settings-window"
            >
              <span id="app-settings-title" className="sr-only">
                {t("settings.title")}
              </span>
              {narrow && (
                <div className="bui-settings-narrow-bar">
                  <span aria-hidden="true" className="bui-settings-narrow-handle" />
                  <div className="bui-settings-narrow-head">
                    {showList ? (
                      <h2 className="bui-settings-narrow-title">{t("settings.title")}</h2>
                    ) : (
                      <>
                        <BuiButton
                          variant="ghost"
                          size="sm"
                          data-settings-back=""
                          aria-label={compactBack ? t("settings.backTo") : undefined}
                          onClick={() => {
                            setNarrowDir("back");
                            setNarrowPage(false);
                            setQuery("");
                          }}
                          icon={<IconChevronLeft size={15} className="rtl:-scale-x-100" />}
                        >
                          {!compactBack ? t("settings.title") : null}
                        </BuiButton>
                        <h2
                          className="bui-settings-narrow-centered"
                          style={{ maxWidth: compactBack ? "calc(100% - 96px)" : "calc(100% - 210px)" }}
                        >
                          {pageLabel(page, place, ctx.desktop)}
                        </h2>
                      </>
                    )}
                    <BuiButton
                      variant="ghost"
                      size="sm"
                      onClick={close}
                      aria-label={t("settings.close")}
                      title={`${t("settings.close")} (${shortcutLabel("close-panel")})`}
                      icon={<IconClose size={16} />}
                    />
                  </div>
                </div>
              )}
              <div className="bui-settings-panes" data-settings-nav-dir={narrow ? narrowDir ?? undefined : undefined}>
                {(!narrow || showList) && (
                  <SettingsNav
                    ctx={ctx}
                    place={place}
                    pages={pages}
                    current={narrow ? null : target.page}
                    query={query}
                    hits={hits}
                    narrow={narrow}
                    onQuery={setQuery}
                    onOpen={(next) => go(next)}
                    onHit={openHit}
                    keyHits={keyHits}
                    onKey={openKey}
                    onClose={close}
                  />
                )}
                {(!narrow || !showList) && (
                  <div className="bui-settings-main">
                    {!narrow && (
                      <SettingsPageHeader
                        page={page}
                        ctx={ctx}
                        place={place}
                        narrow={narrow}
                        onClose={close}
                      />
                    )}
                    <div
                      ref={scrollRef}
                      data-settings-scroll
                      data-settings-content=""
                      className={cn("bui-settings-body bui-scroll", narrow && "is-narrow")}
                    >
                      <div
                        className={cn(
                          "bui-settings-container",
                          isWidePage && "is-wide",
                          narrow && "is-narrow",
                        )}
                      >
                        {narrow && (
                          <SettingsPageHeader page={page} ctx={ctx} place={place} narrow={narrow} />
                        )}
                        {missing && (
                          <BuiAlert
                            type="info"
                            content={t("settings.missingHere", { page: missing, place: place.name })}
                          />
                        )}
                        <div
                          key={target.page}
                          data-settings-page-body={target.page}
                          className="bui-settings-page-enter flex flex-col gap-[22px]"
                        >
                          {page.owner === "place" && state.config === null ? (
                            state.error ? (
                              <SettingsUnreachable
                                place={place.name}
                                onRetry={() =>
                                  void api<ConfigStatus>("/api/config")
                                    .then((config) => dispatch({ type: "configStatus", config }))
                                    .catch(() => {})
                                }
                              />
                            ) : (
                              <>
                                <SettingsSkeletonCard place={place.name} />
                                <SettingsSkeletonCard place={place.name} />
                              </>
                            )
                          ) : (
                            <SettingsPageBody page={target.page} />
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </BuiProvider>
      </SettingsShellContext.Provider>
    </SettingsLook.Provider>
  );
}
