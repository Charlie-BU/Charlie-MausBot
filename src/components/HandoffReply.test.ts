// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Message } from "@/state/store";
import { HandoffChip } from "./HandoffReply";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const row = (phase: "request" | "result", output?: string): Message => ({
  id: `h1-${phase}`, role: "bot", kind: "activity", at: 1,
  roomRequest: { id: "h1", phase },
  comm: { groupId: "room-1", threadId: "room-1-main", withBotId: "mira", withName: "Mira", withColor: "teal" },
  tool: { name: phase === "result" ? "Mira replied" : "Sent to Mira", ok: true, ...(output === undefined ? {} : { output }) },
});

const render = (message: Message) =>
  renderToStaticMarkup(createElement(HandoffChip, { message, bots: [], title: "Open Mira", onClick: () => {} }));

describe("HandoffChip", () => {
  it("shows the teammate's reply under the chip, with the rest behind a disclosure", () => {
    const markup = render(row("result", "Tests pass on main.\n\nDetails: 412 passed."));
    expect(markup).toContain("Mira replied");
    expect(markup).toContain('data-handoff-reply="h1"');
    expect(markup).toContain("Tests pass on main.");
    expect(markup).toContain('aria-expanded="false"');
    expect(markup).toContain("Details: 412 passed.");
  });

  it("shows a one-line reply without a disclosure", () => {
    const markup = render(row("result", "Done."));
    expect(markup).toContain("Done.");
    expect(markup).not.toContain('aria-expanded="false"');
  });

  it("keeps the plain chip for the request row and for a reply with no text", () => {
    for (const message of [row("request", "why"), row("result")]) {
      const markup = render(message);
      expect(markup).toContain('title="Open Mira"');
      expect(markup).not.toContain("data-handoff-reply");
    }
  });

  it("puts the hand-off's done-when on one muted line under the sent chip", () => {
    const sent: Message = { ...row("request"), roomRequest: undefined, tool: { name: "Sent to Mira", ok: true }, doneWhen: "the export opens in Numbers" };
    const markup = render(sent);
    expect(markup).toContain("Sent to Mira");
    expect(markup).toContain("data-handoff-done-when");
    expect(markup).toContain("Done when: the export opens in Numbers");
  });

  it("adds no done-when line when the hand-off set none", () => {
    const sent: Message = { ...row("request"), roomRequest: undefined, tool: { name: "Sent to Mira", ok: true } };
    expect(render(sent)).not.toContain("data-handoff-done-when");
  });

  it("marks the chip when the teammate's hand-off failed", () => {
    const failed: Message = { ...row("result"), tool: { name: "Mira — failed: the build broke", ok: false } };
    const markup = render(failed);
    expect(markup).toContain("Mira — failed: the build broke");
    expect(markup).toMatch(/<button[^>]*class="[^"]*text-bui-danger/);
    expect(render(row("result", "Done."))).not.toContain("text-bui-danger");
    const failedDoneWhen: Message = { ...row("request"), roomRequest: undefined, tool: { name: "Mira — failed", ok: false }, doneWhen: "export ready" };
    expect(render(failedDoneWhen)).toMatch(/<span[^>]*class="[^"]*text-bui-danger[^"]*">Mira — failed<\/span>/);
  });

  it("shows the files a hand-off passed, and the ones a result returned, as chips under the row", () => {
    const report = { kind: "file" as const, path: "/data/attachments/1f0c.pdf", mime: "application/pdf", name: "report.pdf" };
    const sent: Message = { ...row("request"), roomRequest: undefined, tool: { name: "Sent to Mira", ok: true }, attachments: [report] };
    const withFiles = (message: Message, threadId?: string) =>
      renderToStaticMarkup(createElement(HandoffChip, { message, bots: [], title: "Open Mira", onClick: () => {}, threadId }));
    for (const message of [sent, { ...sent, doneWhen: "it opens" }, { ...row("result", "Done."), attachments: [report] }]) {
      const markup = withFiles(message, "chief-main");
      expect(markup).toContain("data-handoff-files");
      expect(markup).toContain("report.pdf");
      expect(markup).not.toContain("/data/attachments");
    }
    expect(withFiles(sent)).not.toContain("data-handoff-files");
    expect(render({ ...sent, attachments: undefined })).not.toContain("data-handoff-files");
  });

  it("renders Markdown in the unified card, cleans Markdown from the preview, and smoothly toggles dual collapse tracks", async () => {
    const md = "今晚 **18:15–19:00 收拾行李**。\n\n- [ ] 护照、身份证\n- [春秋航空](https://flights.ch.com/baggage-rule)";
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () => {
        root.render(createElement(HandoffChip, { message: row("result", md), bots: [], title: "Open Mira", onClick: () => {} }));
      });
      const card = host.querySelector<HTMLElement>(".bui-card.bui-handoff-card")!;
      expect(card).not.toBeNull();
      const previewCollapse = card.querySelector<HTMLElement>(".bui-handoff-preview-collapse")!;
      const bodyCollapse = card.querySelector<HTMLElement>(".bui-handoff-body-collapse")!;
      const toggle = card.querySelector<HTMLButtonElement>("[aria-expanded]")!;
      expect(previewCollapse.dataset.open).toBe("true");
      expect(bodyCollapse.dataset.open).toBe("false");
      expect(previewCollapse.textContent).toBe("今晚 18:15–19:00 收拾行李。");
      expect(previewCollapse.textContent).not.toContain("**");
      expect(bodyCollapse.querySelector("strong")?.textContent).toBe("18:15–19:00 收拾行李");
      expect(bodyCollapse.querySelector("a")?.getAttribute("href")).toBe("https://flights.ch.com/baggage-rule");

      const previewBtn = previewCollapse.querySelector<HTMLButtonElement>("button")!;
      previewBtn.focus();
      await act(async () => { previewBtn.click(); });
      expect(toggle.getAttribute("aria-expanded")).toBe("true");
      expect(previewCollapse.dataset.open).toBe("false");
      expect(bodyCollapse.dataset.open).toBe("true");
      expect(document.activeElement).toBe(toggle);

      await act(async () => { toggle.click(); });
      expect(toggle.getAttribute("aria-expanded")).toBe("false");
      expect(previewCollapse.dataset.open).toBe("true");
      expect(bodyCollapse.dataset.open).toBe("false");
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });
});
