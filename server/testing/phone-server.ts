import { spawn } from "node:child_process";
import { closeSync, openSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { verificationServerArgs, verificationServerEnvironment, type VerificationServer } from "../../scripts/control-omb.ts";

export function spawnPhoneServer(fixture: VerificationServer, release: string, key: string) {
  const { url } = fixture.info;
  writeFileSync(join(fixture.info.dataDir, "host-memory.json"), JSON.stringify({
    totalBytes: 16 * 1024 ** 3, availableBytes: 12 * 1024 ** 3, swapFreeBytes: 0, oomKills: 0, fullStall10: 0,
  }));
  const env = verificationServerEnvironment({
    FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_RELEASE: release, FAKE_CLAUDE_TEXT_DUMP: join(fixture.info.dataDir, "one-shot-dump.json"),
    OMB_TEST_MEMORY_GATE: "1",
  }, fixture.info.dataDir, Number(new URL(url).port));
  const log = openSync(fixture.info.logPath, "a", 0o600);
  try {
    return spawn(process.execPath, verificationServerArgs(env), {
      cwd: fileURLToPath(new URL("../..", import.meta.url)),
      env: { ...env, OMB_TEST_INTERNAL_CAPABILITY_KEY: key },
      stdio: ["ignore", log, log],
    });
  } finally {
    closeSync(log);
  }
}
