import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { launchVerificationServer } from "../../../scripts/control-omb.ts";
import { phonePairingLink } from "../../../packages/phone-protocol/src/pairing-link.ts";

const binary = process.argv[2];
const chromeBinary = process.env.OMB_VERIFY_BROWSER_CHROME;
const agentBrowserBinary = process.env.OMB_VERIFY_BROWSER_BINARY;

if (!binary) throw new Error("Pass compiled BrowserSmoke executable");
if (!chromeBinary || !agentBrowserBinary) {
  throw new Error("Set OMB_VERIFY_BROWSER_CHROME and OMB_VERIFY_BROWSER_BINARY");
}

const controller = new AbortController();
process.once("SIGINT", () => controller.abort());
process.once("SIGTERM", () => controller.abort());

let submittedResult = "";
const pageHtml = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>OMB iOS Browser E2E</title>
<style>
  html, body { margin: 0; padding: 0; background: #fafafb; font: 24px system-ui, sans-serif; }
  #name { position: fixed; left: 60px; top: 110px; width: 360px; height: 80px; font-size: 28px; padding: 0 16px; box-sizing: border-box; }
  #go { position: fixed; left: 60px; top: 220px; width: 280px; height: 80px; font-size: 28px; background: #1c1c1c; color: #fff; border: 0; border-radius: 12px; }
</style>
<input id="name" aria-label="Name" autocomplete="off">
<button id="go" type="button">Say hello</button>
<script>
  const submit = async () => {
    const text = "Hello, " + document.getElementById("name").value;
    document.title = text;
    await fetch("/submitted?text=" + encodeURIComponent(text)).catch(() => {});
  };
  document.getElementById("go").addEventListener("click", submit);
  document.getElementById("name").addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      void submit();
    }
  });
</script>
</html>`;

const pageServer = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  if (req.method === "GET" && url.pathname === "/e2e") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(pageHtml);
    return;
  }
  if (req.method === "GET" && url.pathname === "/submitted") {
    submittedResult = url.searchParams.get("text") ?? "";
    res.writeHead(200, { "content-type": "text/plain" }).end("ok");
    return;
  }
  res.writeHead(404).end();
});
pageServer.listen(0, "127.0.0.1");
await once(pageServer, "listening");
const pageHost = `127.0.0.1:${pageServer.address().port}`;
const testPageURL = `http://${pageHost}/e2e`;

const companionRoot = await mkdtemp(join(tmpdir(), "maus-ios-browser-companion-"));
const oldCompanionDir = process.env.OMB_COMPANION_DIR;
process.env.OMB_COMPANION_DIR = companionRoot;

let fixture;
let controlServer;
let sidecar;
let registry;
let secure;
const sidecarSockets = new Set();

try {
  const cleanEnv = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith("FAKE_") && !k.startsWith("OMB_"))
  );
  fixture = await launchVerificationServer(
    { ...cleanEnv, FAKE_CLAUDE_MODE: "happy", OMB_CDP_CHROME: chromeBinary },
    controller.signal,
    undefined,
    { binaryPath: agentBrowserBinary, executablePath: chromeBinary }
  );

  const apiUrl = fixture.info.url;
  const api = async (method, path, body) => {
    const res = await fetch(apiUrl + path, {
      method,
      headers: { origin: apiUrl, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`${method} ${path} failed: HTTP ${res.status} ${await res.text()}`);
    return res.json();
  };

  const { bots } = await api("GET", "/api/bots");
  if (!bots[0]?.id) throw new Error("Missing fixture bot");
  await api("PUT", "/api/config", {
    features: { browser: true },
    browserEngine: { egress: { allow: [pageHost] } },
  });
  await api("PATCH", `/api/bots/${bots[0].id}`, { browser: true });

  const { DeviceRegistry } = await import("../../../companion/src/devices.ts");
  const { E2ERegistry } = await import("../../../companion/src/e2e/registry.ts");
  const { createE2EOrigin } = await import("../../../companion/src/e2e/origin.ts");
  const { generateKeyPair } = await import("../../../companion/src/e2e/noise.ts");
  const { handleDirectUpgrade } = await import("../../../companion/src/e2e/direct.ts");
  const { createProxyHandler } = await import("../../../companion/src/proxy.ts");

  const devices = new DeviceRegistry();
  registry = new E2ERegistry(devices);
  registry.setKey(generateKeyPair());

  let sidecarOrigin = "";
  const proxy = createProxyHandler({
    harnessPort: Number(new URL(apiUrl).port),
    authenticate: (token) => devices.authenticate(token),
    redeem: (...args) => devices.redeem(...args),
    serverName: () => "Browser E2E Mac",
    hosts: () => ["127.0.0.1"],
    endpoints: () => [{ url: sidecarOrigin, kind: "lan", priority: 1 }],
    e2eDescriptor: (id) => registry.descriptor(id),
    e2ePaired: (context, id) => registry.paired(context, id),
  });
  secure = createE2EOrigin(
    (req, res) => proxy(req, res),
    (...args) => proxy.upgrade(...args)
  );
  sidecar = createServer((_, res) => res.writeHead(403).end());
  sidecar.on("upgrade", (req, socket, head) => handleDirectUpgrade(req, socket, head, registry, secure));
  sidecar.on("connection", (socket) => {
    sidecarSockets.add(socket);
    socket.once("close", () => sidecarSockets.delete(socket));
  });
  sidecar.listen(0, "127.0.0.1");
  await once(sidecar, "listening");
  const sidecarPort = sidecar.address().port;
  sidecarOrigin = `http://127.0.0.1:${sidecarPort}`;

  controlServer = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname === "/grant") {
      const deviceId = url.searchParams.get("device") ?? "";
      const ok = devices.setBrowserControlAccess(deviceId, true);
      res.writeHead(ok ? 200 : 404).end(ok ? "ok" : "not found");
      return;
    }
    if (url.pathname === "/result") {
      res.writeHead(200, { "content-type": "text/plain; charset=utf-8" }).end(submittedResult);
      return;
    }
    res.writeHead(404).end();
  });
  controlServer.listen(0, "127.0.0.1");
  await once(controlServer, "listening");
  const controlURL = `http://127.0.0.1:${controlServer.address().port}`;

  const pairing = devices.openPairing();
  const qr = phonePairingLink({
    address: "127.0.0.1",
    port: sidecarPort,
    token: pairing.token,
    e2e: registry.descriptor(null),
    endpoints: [{ url: sidecarOrigin, kind: "lan", priority: 1 }],
  });

  const child = spawn(resolve(binary), [], {
    stdio: ["pipe", "inherit", "inherit"],
    signal: controller.signal,
    timeout: 120_000,
  });
  const closed = once(child, "close");
  child.stdin.end([qr, testPageURL, controlURL, ""].join("\n"));
  const [exitCode] = await closed;
  if (exitCode !== 0) throw new Error(`BrowserSmoke exited with code ${exitCode}`);
  if (submittedResult !== "Hello, 你好世界") {
    throw new Error(`Expected real Chrome DOM submission "Hello, 你好世界", got ${JSON.stringify(submittedResult)}`);
  }
  console.log("✓ Real Chrome DOM callback confirmed: Hello, 你好世界");
} finally {
  controlServer?.close();
  pageServer.close();
  pageServer.closeAllConnections();
  registry?.closeAll();
  secure?.close();
  for (const s of sidecarSockets) s.destroy();
  if (sidecar) await new Promise((r) => sidecar.close(r));
  if (fixture) {
    await promisify(execFile)(agentBrowserBinary, ["close", "--all"], {
      env: { HOME: fixture.info.dataDir, USERPROFILE: fixture.info.dataDir, PATH: process.env.PATH },
      timeout: 15_000,
    }).catch(() => {});
    await fixture.close();
  }
  if (oldCompanionDir === undefined) delete process.env.OMB_COMPANION_DIR;
  else process.env.OMB_COMPANION_DIR = oldCompanionDir;
  await rm(companionRoot, { recursive: true, force: true });
}
