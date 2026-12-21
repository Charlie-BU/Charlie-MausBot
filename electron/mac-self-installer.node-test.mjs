import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  canSelfInstallMacApp,
  extractCertLeafHash,
  MAC_APP_BUNDLE_ID,
  resolveMacAppBundle,
  spawnMacReplaceAndRelaunch,
  stageMacZipUpdate,
} from "./mac-self-installer.mjs";

function makeDummyMacApp(appPath, { bundleId = MAC_APP_BUNDLE_ID, version = "1.0.0", signAdhoc = false } = {}) {
  const macosDir = join(appPath, "Contents", "MacOS");
  const resourcesDir = join(appPath, "Contents", "Resources");
  mkdirSync(macosDir, { recursive: true });
  mkdirSync(resourcesDir, { recursive: true });
  const binPath = join(macosDir, "OpenMausBot");
  if (process.platform === "darwin" && existsSync("/usr/bin/true")) {
    copyFileSync("/usr/bin/true", binPath);
  } else {
    writeFileSync(binPath, "#!/bin/sh\nexit 0\n");
  }
  chmodSync(binPath, 0o755);
  writeFileSync(
    join(appPath, "Contents", "Info.plist"),
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>${bundleId}</string>
  <key>CFBundleExecutable</key><string>OpenMausBot</string>
  <key>CFBundleShortVersionString</key><string>${version}</string>
  <key>CFBundlePackageType</key><string>APPL</string>
</dict></plist>
`,
  );
  writeFileSync(join(resourcesDir, "version.txt"), version);
  if (signAdhoc && process.platform === "darwin") {
    execFileSync("/usr/bin/codesign", ["--force", "--sign", "-", appPath], { stdio: "ignore" });
  }
}

test("resolveMacAppBundle accepts installed .app paths and rejects App Translocation, DMG volumes, and dev binaries", () => {
  assert.equal(resolveMacAppBundle("/Applications/OpenMausBot.app/Contents/MacOS/OpenMausBot"), "/Applications/OpenMausBot.app");
  assert.equal(resolveMacAppBundle("/Users/me/Applications/OpenMausBot.app/Contents/MacOS/OpenMausBot"), "/Users/me/Applications/OpenMausBot.app");
  assert.equal(
    resolveMacAppBundle("/private/var/folders/xx/yy/T/AppTranslocation/1234/d/OpenMausBot.app/Contents/MacOS/OpenMausBot"),
    null,
  );
  assert.equal(resolveMacAppBundle("/Volumes/OpenMausBot 1.0.2/OpenMausBot.app/Contents/MacOS/OpenMausBot"), null);
  assert.equal(resolveMacAppBundle("/opt/homebrew/bin/node"), null);
  assert.equal(resolveMacAppBundle("/Applications/Bad\nPath.app/Contents/MacOS/OpenMausBot"), null);
});

test("canSelfInstallMacApp verifies write permission on both bundle and parent directory", () => {
  const execPath = "/Applications/OpenMausBot.app/Contents/MacOS/OpenMausBot";
  const checked = [];
  assert.equal(
    canSelfInstallMacApp({
      execPath,
      access: (target) => { checked.push(target); },
    }),
    true,
  );
  assert.deepEqual(checked, ["/Applications/OpenMausBot.app", "/Applications"]);
  assert.equal(
    canSelfInstallMacApp({
      execPath,
      access: (target) => {
        if (target === "/Applications") throw Object.assign(new Error("EACCES"), { code: "EACCES" });
      },
    }),
    false,
  );
});

test("extractCertLeafHash parses certificate leaf fingerprint and returns null for ad-hoc cdhash", () => {
  assert.equal(
    extractCertLeafHash('designated => identifier "com.openmausbot.app" and certificate leaf = H"82D9B6F6BD1EED8E4C0FD12B67D5AD582ECDACB3"'),
    "82d9b6f6bd1eed8e4c0fd12b67d5ad582ecdacb3",
  );
  assert.equal(
    extractCertLeafHash('designated => cdhash H"abcdef0123456789abcdef0123456789abcdef01"'),
    null,
  );
});

test("stageMacZipUpdate rejects mismatched certificate leaf when installed app is certificate-signed", async () => {
  const dir = mkdtempSync(join(tmpdir(), "omb-stage-cert-"));
  try {
    const zipPath = join(dir, "update.zip");
    writeFileSync(zipPath, "fake");
    const mockExecFile = async (cmd, args) => {
      if (cmd === "/usr/bin/ditto") {
        const stageDir = args.at(-1);
        makeDummyMacApp(join(stageDir, "OpenMausBot.app"), { version: "1.0.3" });
        return { stdout: "", stderr: "" };
      }
      if (cmd === "/usr/bin/plutil") {
        const key = args[1];
        if (key === "CFBundleShortVersionString") return { stdout: "1.0.3\n", stderr: "" };
        return { stdout: key === "CFBundleIdentifier" ? MAC_APP_BUNDLE_ID : "OpenMausBot", stderr: "" };
      }
      if (cmd === "/usr/bin/codesign" && args[0] === "--verify") {
        assert.deepEqual(args.slice(3, -1), ["-R", `=certificate leaf = H"${"a".repeat(40)}"`]);
        throw new Error("codesign mismatch");
      }
      if (cmd === "/usr/bin/codesign" && args[0] === "-d") {
        const target = args.at(-1);
        if (target === "/Applications/OpenMausBot.app") {
          return { stdout: 'designated => identifier "com.openmausbot.app" and certificate leaf = H"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"', stderr: "" };
        }
        return { stdout: 'designated => identifier "com.openmausbot.app" and certificate leaf = H"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"', stderr: "" };
      }
      throw new Error(`unexpected cmd ${cmd}`);
    };
    await assert.rejects(
      () => stageMacZipUpdate({ zipPath, cacheDir: dir, expectedVersion: "1.0.3", targetApp: "/Applications/OpenMausBot.app", execFile: mockExecFile }),
      /codesign mismatch/,
    );
    for (const stdout of ["", "designated => identifier unknown"]) {
      await assert.rejects(
        stageMacZipUpdate({
          zipPath, cacheDir: dir, expectedVersion: "1.0.3", targetApp: "/Applications/OpenMausBot.app",
          execFile: (cmd, args) => args[0] === "-d" ? { stdout } : mockExecFile(cmd, args),
        }),
        /signing identity/,
      );
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("real macOS ditto staging + detached atomic replace swaps app bundle and relaunches after old PID exits", { skip: process.platform !== "darwin" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "omb-mac-swap-"));
  try {
    const installDir = join(dir, "Apps");
    const cacheDir = join(dir, "cache");
    const buildDir = join(dir, "build");
    mkdirSync(installDir, { recursive: true });
    mkdirSync(cacheDir, { recursive: true });
    mkdirSync(buildDir, { recursive: true });

    const targetApp = join(installDir, "OpenMausBot.app");
    makeDummyMacApp(targetApp, { version: "1.0.2", signAdhoc: true });

    const newBuildApp = join(buildDir, "OpenMausBot.app");
    makeDummyMacApp(newBuildApp, { version: "1.0.3", signAdhoc: true });

    const zipPath = join(cacheDir, "OpenMausBot-1.0.3-arm64.zip");
    execFileSync("/usr/bin/ditto", ["-c", "-k", "--sequesterRsrc", "--keepParent", newBuildApp, zipPath]);

    for (const expectedVersion of ["1.0.4", undefined]) {
      await assert.rejects(stageMacZipUpdate({ zipPath, cacheDir, targetApp, expectedVersion }), /version/i);
      assert.equal(readFileSync(join(targetApp, "Contents/Resources/version.txt"), "utf8"), "1.0.2");
    }
    const { stagedApp, stageDir } = await stageMacZipUpdate({ zipPath, cacheDir, targetApp, expectedVersion: "1.0.3" });
    assert.equal(existsSync(stagedApp), true);

    // Fake relaunch command records the path that was launched instead of opening Finder/LaunchServices.
    const launchLog = join(dir, "launched.txt");
    const launchBin = join(dir, "fake-open.sh");
    writeFileSync(launchBin, `#!/bin/sh\nprintf '%s' "$1" > "${launchLog}"\n`);
    chmodSync(launchBin, 0o755);

    // Spawn a short-lived process standing in for the quitting Electron app.
    const sleeper = spawn("/bin/sleep", ["0.3"]);
    const logFile = join(dir, "updater.log");
    const child = await spawnMacReplaceAndRelaunch({
      pid: sleeper.pid,
      targetApp,
      stagedApp,
      stageDir,
      zipPath,
      logFile,
      launchBin,
    });

    child.ref();
    const code = await new Promise((resolve, reject) => child.once("error", reject).once("exit", resolve));
    assert.equal(code, 0);
    assert.equal(existsSync(launchLog), true, `relaunch did not fire; log:\n${existsSync(logFile) ? readFileSync(logFile, "utf8") : ""}`);
    assert.equal(readFileSync(launchLog, "utf8"), targetApp);
    assert.equal(readFileSync(join(targetApp, "Contents", "Resources", "version.txt"), "utf8"), "1.0.3");
    assert.equal(existsSync(stageDir), false, "staging dir cleaned up");
    assert.equal(existsSync(zipPath), false, "downloaded zip cleaned up");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("failed relaunch restores the installed app and reopens it", { skip: process.platform === "win32" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "omb-rollback-"));
  try {
    const targetApp = join(dir, "Old app.app");
    const stageDir = join(dir, "stage");
    const stagedApp = join(stageDir, "New app.app");
    const zipPath = join(dir, "update.zip");
    makeDummyMacApp(targetApp, { version: "1" });
    makeDummyMacApp(stagedApp, { version: "2" });
    writeFileSync(zipPath, "archive");
    const launchBin = join(dir, "launch");
    const logFile = join(dir, "log");
    writeFileSync(launchBin, `#!/bin/sh
version=$(cat "$1/Contents/Resources/version.txt")
echo "launch $version"
test "$version" = 1
`, { mode: 0o755 });
    const child = await spawnMacReplaceAndRelaunch({ pid: 99999999, targetApp, stagedApp, stageDir, zipPath, logFile, launchBin });
    child.ref();
    const code = await new Promise((resolve, reject) => child.once("error", reject).once("exit", resolve));
    assert.equal(code, 1);
    assert.match(readFileSync(logFile, "utf8"), /launch 2[\s\S]*launch 1/);
    assert.equal(readFileSync(join(targetApp, "Contents/Resources/version.txt"), "utf8"), "1");
    assert.ok(existsSync(zipPath));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a failed helper spawn rejects before requesting a restart", async () => {
  await assert.rejects(
    spawnMacReplaceAndRelaunch({ spawn: () => spawn(join(tmpdir(), "omb-missing-swap-helper")) }),
    { code: "ENOENT" },
  );
});
