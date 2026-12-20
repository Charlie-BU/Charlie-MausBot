import { Component, type ReactNode } from "react";

import { BuiButton, BuiResult, useBuiScope } from "@/beautiful";
import { initAnalytics, track } from "@/lib/analytics";
import { t } from "@/lib/i18n";

// React unmounts everything below a root that has no error boundary when a render or an effect throws (react.dev,
// "Catching rendering errors with an error boundary"), which left a page showing only the body's background.
export class PageBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch() {
    void initAnalytics();
    track("app_load", { stage: "error" });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return <PageError message={this.state.error.message} />;
  }
}

function PageError({ message }: { message: string }) {
  return (
    <div role="alert" {...useBuiScope("bui-page-error")}>
      <BuiResult heading="h1" title={t("page.broken.title")}
        subTitle={<><p>{t("page.broken.body")}</p><p dir="auto" className="bui-meta mt-3">{message}</p></>}
        extra={<BuiButton variant="primary" onClick={() => location.reload()}>{t("page.broken.reload")}</BuiButton>} />
    </div>
  );
}
