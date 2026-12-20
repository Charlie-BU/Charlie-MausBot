import { BuiButton, BuiModal } from "@/beautiful";
import { Layer } from "./Layer";
import {
  APP_NAME,
  APP_REPOSITORY,
  DOCS_URL,
  LICENSE_URL,
  RELEASES_URL,
  appVersion,
  openExternalLink,
  platformLabel,
} from "@/lib/app-links";
import { productName } from "@/lib/brand";
import { t } from "@/lib/i18n";
import { useOtherServerName } from "@/lib/other-server";

/** The app's own version first; `server` (useOtherServerName: set only when the app's window shows another server) adds a
 * line naming it with the version its page runs. A browser, or an app too old to say, keeps the page's version on one line. */
export function aboutVersionLines({ app, bundle, platform, server }: {
  app?: { version: string } | null;
  bundle: string;
  platform: string | null;
  server: string | null;
}): string[] {
  const line = (version: string) => `${t("about.version", { version })}${platform ? ` · ${platform}` : ""}`;
  if (!app?.version) return [line(bundle)];
  return server ? [line(app.version), t("about.connectedTo", { name: server, version: bundle })] : [line(app.version)];
}

export function AboutDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const server = useOtherServerName(open);
  const desktop = typeof window === "undefined" ? undefined : window.ogb;
  const [version, connected] = aboutVersionLines({ app: desktop?.app, bundle: appVersion(), platform: platformLabel(desktop?.platform), server });
  return (
    <Layer modal={open}>
      <BuiModal open={open} onClose={onClose} ariaLabel={productName()} closable={false}
        className="bui-about" width={380}
        footer={<BuiButton block data-autofocus="" onClick={onClose}>{t("common.close")}</BuiButton>}>
        <img src="/app-icon.svg" alt="" width={56} height={56} />
        <h2>{productName()}</h2>
        <p className="bui-meta">{version}</p>
        {connected && <p className="bui-meta">{connected}</p>}
        <p className="bui-about-caption">{t("about.tagline", { app: APP_NAME })}</p>
        <div className="bui-about-links">
          <AboutLink href={APP_REPOSITORY} label="GitHub" />
          <AboutLink href={DOCS_URL} label={t("about.docs")} />
          <AboutLink href={RELEASES_URL} label={t("about.releases")} />
          <AboutLink href={LICENSE_URL} label={t("about.license")} />
        </div>
      </BuiModal>
    </Layer>
  );
}

function AboutLink({ href, label }: { href: string; label: string }) {
  return <BuiButton variant="link" onClick={() => void openExternalLink(href)} className="bui-link">{label}</BuiButton>;
}
