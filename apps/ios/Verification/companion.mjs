import { generateKeyPairSync, randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { phonePairingLink } from "../../../packages/phone-protocol/src/pairing-link.ts";

export async function withCompanion(harness, run) {
  const root = await mkdtemp(join(tmpdir(), "maus-ios-companion-"));
  const old = process.env.OMB_COMPANION_DIR;
  process.env.OMB_COMPANION_DIR = root;
  try {
    const { DATA_DIR } = await import("../../../companion/src/state.ts");
    if (DATA_DIR !== root) throw Error("Companion test storage was not isolated");
    const { DeviceRegistry } = await import("../../../companion/src/devices.ts");
    const { E2ERegistry } = await import("../../../companion/src/e2e/registry.ts");
    const { createE2EOrigin } = await import("../../../companion/src/e2e/origin.ts");
    const { generateKeyPair } = await import("../../../companion/src/e2e/noise.ts");
    const { handleDirectUpgrade } = await import("../../../companion/src/e2e/direct.ts");
    const { createProxyHandler } = await import("../../../companion/src/proxy.ts");
    const devices = new DeviceRegistry();
    const registry = new E2ERegistry(devices);
    registry.setKey(generateKeyPair());
    const proxy = createProxyHandler({
      harnessPort: Number(new URL(harness).port),
      authenticate: (token) => devices.authenticate(token),
      redeem: (...args) => devices.redeem(...args),
      serverName: () => "Fixture Mac",
      hosts: () => ["127.0.0.1"],
      endpoints: () => [{ url: origin, kind: "lan", priority: 1 }],
      e2eDescriptor: (id) => registry.descriptor(id),
      e2ePaired: (context, id) => registry.paired(context, id),
    });
    const secure = createE2EOrigin((request, response) => proxy(request, response),
      (...args) => proxy.upgrade(...args));
    let plaintext = 0;
    const sidecar = createServer((request, response) => {
      plaintext++;
      response.writeHead(403).end();
    });
    sidecar.on("upgrade", (request, socket, head) => {
      handleDirectUpgrade(request, socket, head, registry, secure);
    });
    const clients = new Set();
    sidecar.on("connection", (socket) => {
      clients.add(socket);
      socket.once("close", () => clients.delete(socket));
    });
    sidecar.listen(0, "127.0.0.1");
    await once(sidecar, "listening");
    const port = sidecar.address().port;
    const origin = "http://127.0.0.1:" + port;
    try {
      const pairing = devices.openPairing();
      const qr = phonePairingLink({
        address: "127.0.0.1", port, token: pairing.token, e2e: registry.descriptor(null),
        endpoints: [{ url: origin, kind: "lan", priority: 1 }],
      });
      if (!qr || !qr.includes("&e2e=")) throw Error("No encrypted pairing invitation");
      await run(qr);
      await withRelay(devices, registry, secure, run);
      if (plaintext !== 0) throw Error("Unexpected plaintext HTTP");
      if (!devices.records().some((device) => device.e2eAt)) throw Error("This device has no encrypted session");
      console.log("✓ Encrypted desktop QR, no plaintext requests");
    } finally {
      registry.closeAll();
      secure.close();
      for (const client of clients) client.destroy();
      await new Promise((resolve) => sidecar.close(resolve));
    }
  } finally {
    if (old === undefined) delete process.env.OMB_COMPANION_DIR;
    else process.env.OMB_COMPANION_DIR = old;
    await rm(root, { recursive: true, force: true });
  }
}

async function withRelay(devices, registry, secure, run) {
  const { b64u, ed25519RawPublicKey, mintRelayToken } = await import("../../../companion/src/e2e/credentials.ts");
  const { RelayClient } = await import("../../../companion/src/e2e/relay-client.ts");
  const { TRANSPORT_RELAY } = await import("../../../companion/src/e2e/noise.ts");
  const { spawnRelay, freePort, waitFor } = await import("../../../companion/test/e2e/rig.ts");
  const { privateKey } = generateKeyPairSync("ed25519");
  const relay = await spawnRelay(ed25519RawPublicKey(privateKey), await freePort());
  let client;
  try {
    const hostId = randomBytes(16);
    const nodes = ["relay1.openmausbot.com"];
    const iat = Math.floor(Date.now() / 1000);
    const token = mintRelayToken({ v: 1, kid: "k1", hid: b64u(hostId), iid: "ios-test", iat, exp: iat + 600 }, privateKey);
    registry.setRelay({ hostId, nodes });
    const pairing = devices.openPairing();
    client = new RelayClient({
      token, nodes, baseUrl: () => relay.url,
      admissionSet: () => registry.admissionSet(),
      accept(transport) {
        const session = registry.accept(transport, TRANSPORT_RELAY, "relay", (context) => secure.connect(context));
        return session && {
          receive: (data, binary) => session.receive(data, binary),
          transportClosed: (code) => session.transportClosed(code),
        };
      },
      tokenRejected: () => client.stop(),
    });
    devices.onChange(() => client.refreshAdmission());
    registry.onAdmissionChange(() => client.refreshAdmission());
    client.start();
    await waitFor(() => client.status === "connected", 10000);
    const qr = phonePairingLink({
      address: "relay-only.invalid", port: 443, token: pairing.token, e2e: registry.descriptor(null),
    });
    await run(qr, relay.url);
  } finally {
    client?.stop();
    await relay.stop();
  }
}
