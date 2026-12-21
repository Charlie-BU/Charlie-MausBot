import { chmodSync, lstatSync, readdirSync, realpathSync } from "node:fs";
import { join, sep } from "node:path";
import { antigravityRuntimesRoot } from "../engine-roots.ts";
import { removeTempDir } from "./cleanup.ts";

/** Only unseal real release directories inside this test's disposable home. */
export async function removeAntigravityFixture(home: string, root = join(antigravityRuntimesRoot(home), `${process.platform}-${process.arch}`)) {
  const versions = join(root, "versions");
  if (process.platform !== "win32" && lstatSync(versions, { throwIfNoEntry: false })?.isDirectory()
    && realpathSync(versions).startsWith(realpathSync(home) + sep)) {
    for (const entry of readdirSync(versions, { withFileTypes: true })) {
      if (entry.isDirectory() && /^[0-9a-f]{64}$/.test(entry.name)) chmodSync(join(versions, entry.name), 0o700);
    }
  }
  await removeTempDir(home);
}
