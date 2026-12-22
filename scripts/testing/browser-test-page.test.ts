import { expect, it } from "vitest";
import { allowList, browserEgressConfigSchema } from "../../server/browser/egress/policy.ts";
import { startBrowserTestPage } from "./browser-test-page.ts";

it("allows only the browser exercise port and serves no fixture APIs there", async () => {
  const page = await startBrowserTestPage();
  try {
    const url = new URL(page.url);
    const port = Number(url.port);
    expect(url.hostname).toBe("127.0.0.1");
    const rules = browserEgressConfigSchema.parse(page.browserEngine.egress);
    const allows = allowList(rules.allow);
    expect(rules.localNetwork).toBeUndefined();
    expect(allows(url.hostname, port)).toBe(true);
    expect(allows(url.hostname, port - 1)).toBe(false);
    expect(allows("127.0.0.2", port)).toBe(false);
    expect(await (await fetch(url)).text()).toContain("OpenMausBot browser test");
    expect((await fetch(new URL("/api/config", url))).status).toBe(404);
    expect((await fetch(url, { method: "POST" })).status).toBe(404);
  } finally {
    page.close();
  }
});
