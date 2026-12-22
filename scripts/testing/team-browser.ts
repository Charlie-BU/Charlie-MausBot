import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { onTestFinished } from "vitest";

import { NOTICES } from "../../src/lib/notices.ts";
import type { CloudSendFixture } from "./cloud-send-fixture.ts";
import { agentBrowser, openUiPreview, sessionEnv } from "./control-omb-ui.ts";
import { mountPreview } from "./preview-fixture.ts";

let nextBrowser = 0;

export async function openTeamBrowser({ fx, tools, token, title, size, query = "" }: {
  fx: CloudSendFixture;
  tools: { binary: string; chrome: string | null };
  token: string;
  title: string;
  size: readonly [string, string];
  query?: string;
}) {
  // Allocate before launch. A failed open must never reuse a previous person's browser or proxy.
  const id = nextBrowser++;
  const home = join(fx.root, `b${id}`);
  mkdirSync(join(home, "tmp"), { recursive: true });
  const env = sessionEnv({ home, session: `t${id}`, chrome: tools.chrome });
  const preview = await mountPreview({ info: { url: fx.team!.base } }, {
    entry: "/scripts/testing/threads-preview.tsx", route: "/__threads.html", title,
    logLevel: "warn", proxyHeaders: { ...fx.edge, authorization: `Bearer ${token}` },
  });
  const browser = (...args: string[]) => agentBrowser(tools.binary, env, args, 120_000);
  const evaluate = async <T>(js: string) => (await browser("eval", js)).result as T;
  let closing: Promise<void> | undefined;
  const close = () => closing ??= browser("close").catch(() => {}).then(() => preview.close());
  onTestFinished(close);

  await browser("set", "viewport", ...size);
  await browser("open", new URL("/package.json", preview.previewUrl).href);
  await evaluate(`(() => { for (const notice of ${JSON.stringify(NOTICES)}) localStorage.setItem(notice, "1"); return true; })()`);
  await openUiPreview(preview.previewUrl + query, (args, timeoutMs) => agentBrowser(tools.binary, env, args, timeoutMs));
  return { browser, evaluate, close };
}
