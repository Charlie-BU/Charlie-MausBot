import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import type { UpdaterState } from "@/lib/updater";

const fixture = vi.hoisted(() => ({ state: null as UpdaterState | null }));
vi.mock("@/lib/updater", () => ({ useUpdaterState: () => fixture.state }));
import { UpdatesRow } from "./AppSettingsRows";

afterEach(() => vi.unstubAllGlobals());
function render(state: UpdaterState | null) {
  fixture.state = state;
  vi.stubGlobal("window", {
    ogb: { updater: { check: vi.fn(), download: vi.fn(), cancel: vi.fn(), install: vi.fn(), onState: vi.fn() } },
  });
  return renderToStaticMarkup(createElement(UpdatesRow));
}

it("says nothing about updates on a page the desktop app doesn't answer, such as another server's", () => {
  expect(render(null)).toBe("");
});

it("shows available version, download/cancel controls, progress, and install mode actions", () => {
  expect(render({ status: "idle" })).toContain("Check for updates");

  const available = render({ status: "available", version: "1.0.1", releaseNotes: "- Faster startup" });
  expect(available).toContain("MausBot 1.0.1 is available.");
  expect(available).toContain("Download update");
  expect(available).toContain("What&#x27;s new");
  expect(available).toContain("Faster startup");

  const downloading = render({ status: "downloading", version: "1.0.1", percent: 40 });
  expect(downloading).toContain("Downloading 1.0.1 · 40%");
  expect(downloading).toContain("Cancel");
  expect(downloading).toContain('role="progressbar"');

  const ready = render({ status: "downloaded", version: "1.0.1" });
  expect(ready).toContain("MausBot 1.0.1 is ready. Restart the app to apply it.");
  expect(ready).toContain("Restart and install");

  const dmg = render({ status: "downloaded", version: "1.0.1", installMode: "dmg" });
  expect(dmg).toContain("Open installer");
  expect(dmg).toContain("Applications");

  expect(render({ status: "downloaded", version: "1.0.1", installMode: "handoff" })).toContain(
    "MausBot 1.0.1 is ready. Install it in a terminal.",
  );
});
