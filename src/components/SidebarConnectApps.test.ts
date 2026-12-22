import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { initialState } from "@/state/store";

vi.mock("@/state/store", async (original) => ({ ...await original<typeof import("@/state/store")>(), useStore: () => ({ state: initialState, dispatch: vi.fn() }) }));

import { APP_FACES, POPULAR_APPS, SidebarConnectApps, appFaces } from "./SidebarConnectApps";
import { ServiceIcon } from "./ServiceIcon";

const card = (slug: string) => ({ slug, label: slug, logo: `https://logos.example/${slug}.png`, domain: null });

describe("the Apps faces", () => {
  it("uses bundled icons and initials without reporting app domains to a favicon service", () => {
    const html = renderToStaticMarkup(createElement(SidebarConnectApps));
    expect(html.match(/<svg /g)).toHaveLength(3);
    expect(html).not.toContain("<img");
    const unknown = renderToStaticMarkup(createElement(ServiceIcon, { card: { label: "Internal Tool", logo: null, domain: "internal.example" } }));
    expect(unknown).toContain(">IT<");
    expect(unknown).not.toContain("internal.example");
  });
  it("shows popular apps until something is connected", () => {
    expect(appFaces([], new Map()).map((face) => face.slug)).toEqual(POPULAR_APPS.map((app) => app.slug));
  });

  it("puts connected apps first, fills with popular ones, and never shows more than three", () => {
    const cards = new Map([["github", card("github")], ["gmail", card("gmail")], ["slack", card("slack")]]);
    const filled = appFaces(["github", "gmail"], cards);
    expect(filled.map((face) => face.slug)).toEqual(["github", "gmail", "slack"]);
    expect(filled[2]?.logo).toBe("https://logos.example/slack.png");
    const many = new Map(["a", "b", "c", "d"].map((slug) => [slug, card(slug)]));
    expect(appFaces(["a", "b", "c", "d"], many)).toHaveLength(APP_FACES);
  });

  it("draws a 36px pill with a 13px medium label and three overlapping 16px logos whose outer two fan out on hover", () => {
    const html = renderToStaticMarkup(createElement(SidebarConnectApps));
    expect(html).toMatch(/class="bui-btn bui group\/apps h-9 min-w-0 flex-1 [^"]*rounded-full [^"]*text-\[13px\] font-medium text-bui-ink/);
    const faces = [...html.matchAll(/data-app-face="[^"]+" class="([^"]*)"/g)].map(([, classes]) => classes!);
    expect(faces).toHaveLength(3);
    for (const face of faces) expect(face).toContain("size-[18px] shrink-0 items-center justify-center overflow-hidden rounded-bui-chip p-px");
    expect(faces[0]).toContain("motion-safe:group-hover/apps:-rotate-[8deg]");
    expect(faces[1]).not.toContain("-ms-1.5");
    expect(faces[1]).not.toContain("rotate");
    expect(faces[2]).toContain("motion-safe:group-hover/apps:translate-x-[3px] motion-safe:group-hover/apps:rotate-[8deg]");
  });

  it("is a rounded 36px puzzle button on the collapsed rail, named for screen readers", () => {
    const html = renderToStaticMarkup(createElement(SidebarConnectApps, { circle: true }));
    expect(html).toMatch(/data-tour="nav-apps"[^>]*aria-label="Apps" data-bui-hint="Apps"[^>]*class="bui-btn bui size-9 rounded-full [^"]*"/);
    expect(html).toContain("lucide-puzzle");
    expect(html).not.toContain("data-app-face");
  });

  it("keeps a connected app it cannot draw yet out, and the popular ones in", () => {
    expect(appFaces(["linear"], new Map()).map((face) => face.slug)).toEqual(["gmail", "slack", "notion"]);
  });
});
